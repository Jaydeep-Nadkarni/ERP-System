-- =====================================================================================
-- Mangesh Alloys ERP — calculation views + Power BI reporting views
-- Applied by Prisma migration 20261128000100_reporting_views (this file is the readable source).
-- Business rule IDs refer to docs/BUSINESS_RULES.md.
-- Schema `reporting`    : read by role powerbi_ro    (no salary data)
-- Schema `reporting_hr` : read by role powerbi_hr_ro (salary / attendance)
-- =====================================================================================

-- Exactly one OPEN/ACKNOWLEDGED alert per dedupe key (BR-90)
CREATE UNIQUE INDEX IF NOT EXISTS alerts_open_dedupe_key ON alerts (dedupe_key) WHERE status <> 'RESOLVED';

CREATE SCHEMA IF NOT EXISTS reporting;
CREATE SCHEMA IF NOT EXISTS reporting_hr;

-- -------------------------------------------------------------------------------------
-- public.v_po_line_progress — single source of truth for PO line quantities (BR-43..BR-51)
-- Used by the API and by reporting views.
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_po_line_progress AS
WITH basis AS (
  SELECT COALESCE((SELECT value #>> '{}' FROM system_settings WHERE key = 'po.producedBasis'), 'GOOD') AS produced_basis
),
prod AS (
  SELECT pe.po_line_id,
         SUM(pe.qty) AS gross_qty,
         SUM(COALESCE(rej.rejected_qty, 0)) AS rejected_qty
  FROM production_entries pe
  LEFT JOIN (
    SELECT production_entry_id, SUM(rejected_qty) AS rejected_qty
    FROM quality_inspections WHERE record_status = 'ACTIVE' AND production_entry_id IS NOT NULL
    GROUP BY production_entry_id
  ) rej ON rej.production_entry_id = pe.id
  WHERE pe.po_line_id IS NOT NULL AND pe.status = 'APPROVED' AND pe.record_status = 'ACTIVE'
  GROUP BY pe.po_line_id
),
disp AS (
  SELECT dl.po_line_id,
         SUM(dl.qty) AS qty,
         COUNT(DISTINCT d.id) AS batches,
         MIN(d.dispatch_date) AS first_dispatch_date,
         MAX(d.dispatch_date) AS last_dispatch_date
  FROM dispatch_lines dl JOIN dispatches d ON d.id = dl.dispatch_id
  WHERE d.status = 'ACTIVE'
  GROUP BY dl.po_line_id
),
adj AS (
  SELECT po_line_id,
         SUM(CASE WHEN field = 'PRODUCED' THEN qty ELSE 0 END) AS produced_adj,
         SUM(CASE WHEN field = 'DISPATCHED' THEN qty ELSE 0 END) AS dispatched_adj
  FROM po_qty_adjustments WHERE status = 'APPROVED'
  GROUP BY po_line_id
),
calc AS (
  SELECT l.id AS po_line_id,
         l.po_id,
         l.line_no,
         l.item_id,
         p.customer_id,
         p.po_number,
         p.po_date,
         l.committed_date,
         l.order_qty,
         l.unit_weight,
         l.po_price,
         l.moulding_type,
         l.state AS line_state,
         p.state AS po_state,
         COALESCE(prod.gross_qty, 0) AS produced_gross_qty,
         COALESCE(prod.rejected_qty, 0) AS rejected_qty,
         (CASE WHEN (SELECT produced_basis FROM basis) = 'GROSS'
               THEN COALESCE(prod.gross_qty, 0)
               ELSE COALESCE(prod.gross_qty, 0) - COALESCE(prod.rejected_qty, 0) END)
           + COALESCE(adj.produced_adj, 0) AS produced_qty,
         COALESCE(disp.qty, 0) + COALESCE(adj.dispatched_adj, 0) AS dispatched_qty,
         COALESCE(disp.batches, 0) AS dispatch_batches,
         disp.first_dispatch_date,
         disp.last_dispatch_date
  FROM customer_po_lines l
  JOIN customer_pos p ON p.id = l.po_id
  LEFT JOIN prod ON prod.po_line_id = l.id
  LEFT JOIN disp ON disp.po_line_id = l.id
  LEFT JOIN adj  ON adj.po_line_id  = l.id
)
SELECT c.*,
       c.order_qty - c.dispatched_qty                                   AS pending_customer_qty,
       GREATEST(c.order_qty - c.produced_qty, 0)                        AS pending_production_qty,
       GREATEST(c.produced_qty - c.order_qty, 0)                        AS over_production_qty,
       GREATEST(c.order_qty - c.produced_qty, 0) * c.unit_weight        AS pending_production_weight,
       GREATEST(c.order_qty - c.dispatched_qty, 0) * c.unit_weight      AS pending_customer_weight,
       c.order_qty * c.unit_weight                                      AS total_weight,
       c.order_qty * COALESCE(c.po_price, 0)                            AS order_value,
       CASE
         WHEN c.line_state = 'CANCELLED' OR c.po_state = 'CANCELLED' THEN 'CANCELLED'
         WHEN c.line_state = 'CLOSED'    OR c.po_state = 'CLOSED'    THEN 'CLOSED'
         WHEN c.line_state = 'ON_HOLD'   OR c.po_state = 'ON_HOLD'   THEN 'ON_HOLD'
         WHEN c.dispatched_qty >= c.order_qty THEN 'FULLY_DISPATCHED'
         WHEN c.dispatched_qty > 0            THEN 'PARTIALLY_DISPATCHED'
         WHEN c.produced_qty  >= c.order_qty  THEN 'PRODUCTION_COMPLETED'
         WHEN c.produced_qty  > 0             THEN 'PARTIALLY_PRODUCED'
         ELSE 'OPEN'
       END AS status,
       CASE WHEN c.dispatched_qty >= c.order_qty AND c.committed_date IS NOT NULL
            THEN (c.last_dispatch_date - c.committed_date) END          AS delay_days,
       CASE WHEN c.dispatched_qty < c.order_qty AND c.committed_date IS NOT NULL
                 AND c.line_state = 'ACTIVE' AND c.po_state = 'ACTIVE' AND CURRENT_DATE > c.committed_date
            THEN (CURRENT_DATE - c.committed_date) ELSE 0 END           AS overdue_days
FROM calc c;

-- Material book stock (BR-21, BR-23, BR-27)
CREATE OR REPLACE VIEW public.v_material_stock AS
WITH bal AS (
  SELECT material_id, SUM(qty) AS book_qty,
         SUM(CASE WHEN type = 'INWARD' THEN qty ELSE 0 END) AS total_inward,
         SUM(CASE WHEN type = 'CONSUMPTION' THEN -qty ELSE 0 END) AS total_consumption,
         MAX(txn_date) AS last_movement_date
  FROM inventory_transactions GROUP BY material_id
),
wavg AS (
  SELECT material_id,
         CASE WHEN SUM(qty) > 0 THEN SUM(qty * unit_rate) / SUM(qty) END AS avg_rate
  FROM material_price_history WHERE is_active GROUP BY material_id
),
latest AS (
  SELECT DISTINCT ON (material_id) material_id, unit_rate AS latest_rate, price_date AS latest_price_date
  FROM material_price_history WHERE is_active ORDER BY material_id, price_date DESC, id DESC
),
factor AS (
  SELECT COALESCE((SELECT (value #>> '{}')::numeric FROM system_settings WHERE key = 'inventory.moderateFactor'), 1.5) AS f
)
SELECT m.id AS material_id, m.code, m.name, m.category, u.code AS uom,
       COALESCE(b.book_qty, 0) AS book_qty,
       COALESCE(b.total_inward, 0) AS total_inward,
       COALESCE(b.total_consumption, 0) AS total_consumption,
       b.last_movement_date,
       m.min_stock,
       COALESCE(m.moderate_factor, (SELECT f FROM factor)) AS moderate_factor,
       m.reorder_target,
       CASE
         WHEN COALESCE(b.book_qty, 0) <= 0 THEN 'OUT_OF_STOCK'
         WHEN m.min_stock IS NULL THEN 'NOT_SET'
         WHEN COALESCE(b.book_qty, 0) < m.min_stock THEN 'LOW'
         WHEN COALESCE(b.book_qty, 0) < m.min_stock * COALESCE(m.moderate_factor, (SELECT f FROM factor)) THEN 'MODERATE'
         ELSE 'OK'
       END AS stock_status,
       GREATEST(COALESCE(m.min_stock, 0) - COALESCE(b.book_qty, 0), 0) AS deficit_qty,
       CASE WHEN m.reorder_target IS NOT NULL THEN GREATEST(m.reorder_target - COALESCE(b.book_qty, 0), 0) END AS suggested_reorder_qty,
       w.avg_rate, l.latest_rate, l.latest_price_date,
       COALESCE(b.book_qty, 0) * w.avg_rate    AS value_avg,
       COALESCE(b.book_qty, 0) * l.latest_rate AS value_latest
FROM materials m
JOIN units_of_measure u ON u.id = m.uom_id
LEFT JOIN bal b    ON b.material_id = m.id
LEFT JOIN wavg w   ON w.material_id = m.id
LEFT JOIN latest l ON l.material_id = m.id
WHERE m.deleted_at IS NULL;

-- -------------------------------------------------------------------------------------
-- Reporting (Power BI) — dimensions
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE VIEW reporting.dim_date AS
SELECT d::date AS date,
       EXTRACT(YEAR FROM d)::int AS year,
       EXTRACT(MONTH FROM d)::int AS month,
       TO_CHAR(d, 'Mon-YYYY') AS month_label,
       EXTRACT(QUARTER FROM d)::int AS quarter,
       EXTRACT(ISOYEAR FROM d)::int AS iso_year,
       EXTRACT(WEEK FROM d)::int AS iso_week,
       TO_CHAR(d, 'Dy') AS weekday,
       CASE WHEN EXTRACT(MONTH FROM d) >= 4
            THEN EXTRACT(YEAR FROM d)::int || '-' || LPAD(((EXTRACT(YEAR FROM d)::int + 1) % 100)::text, 2, '0')
            ELSE (EXTRACT(YEAR FROM d)::int - 1) || '-' || LPAD((EXTRACT(YEAR FROM d)::int % 100)::text, 2, '0') END AS financial_year
FROM generate_series(DATE '2024-04-01', DATE '2031-03-31', INTERVAL '1 day') d;

CREATE OR REPLACE VIEW reporting.dim_customer AS
SELECT id AS customer_id, code, name, city, state, active FROM customers WHERE deleted_at IS NULL;

CREATE OR REPLACE VIEW reporting.dim_vendor AS
SELECT id AS vendor_id, code, name, city, payment_terms_days, rating, active FROM vendors WHERE deleted_at IS NULL;

CREATE OR REPLACE VIEW reporting.dim_material AS
SELECT m.id AS material_id, m.code, m.name, m.category, u.code AS uom, m.min_stock, m.reorder_target, m.urgency, m.active
FROM materials m JOIN units_of_measure u ON u.id = m.uom_id WHERE m.deleted_at IS NULL;

CREATE OR REPLACE VIEW reporting.dim_item AS
SELECT i.id AS item_id, i.code, i.name, i.customer_id, c.name AS customer_name,
       i.unit_weight, i.qty_per_box, i.unit_weight * i.qty_per_box AS box_weight,
       i.rr_weight, i.unit_weight + COALESCE(i.rr_weight, 0) AS pouring_weight,
       i.mold_type, i.core_required, i.core_type, i.moulding_type AS hm_mm, i.machining,
       COALESCE((SELECT SUM(cw.core_weight * cw.cores_per_casting) FROM item_core_weights cw WHERE cw.item_id = i.id), 0) AS core_weight_total,
       i.active
FROM items i LEFT JOIN customers c ON c.id = i.customer_id WHERE i.deleted_at IS NULL;

-- -------------------------------------------------------------------------------------
-- Facts
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE VIEW reporting.material_stock AS SELECT * FROM public.v_material_stock;

CREATE OR REPLACE VIEW reporting.fact_inventory_txn AS
SELECT t.id AS txn_id, t.txn_date AS date, t.material_id, m.name AS material, t.type, t.qty, t.unit_rate, t.value,
       t.ref_type, l.code AS location, h.heat_no
FROM inventory_transactions t
JOIN materials m ON m.id = t.material_id
JOIN stock_locations l ON l.id = t.location_id
LEFT JOIN heats h ON h.id = t.heat_id;

CREATE OR REPLACE VIEW reporting.fact_inward AS
SELECT i.id AS inward_id, i.inward_no, i.inward_date AS date, i.bill_no, i.vendor_id, v.name AS vendor,
       i.material_id, m.name AS material, i.qty, i.unit_rate, i.taxable_amount, i.gst_pct, i.gst_amount,
       i.freight, i.other_charges, i.total_amount, i.landed_unit_cost, i.payment_status, i.qc_status, i.status
FROM material_inwards i
JOIN materials m ON m.id = i.material_id
LEFT JOIN vendors v ON v.id = i.vendor_id;

CREATE OR REPLACE VIEW reporting.fact_consumption AS
SELECT c.id AS consumption_id, c.consumption_date AS date, c.material_id, m.name AS material, c.qty,
       h.heat_no, c.purpose, c.status
FROM material_consumptions c
JOIN materials m ON m.id = c.material_id
LEFT JOIN heats h ON h.id = c.heat_id;

CREATE OR REPLACE VIEW reporting.fact_price_history AS
SELECT p.id AS price_id, p.price_date AS date, p.material_id, m.name AS material, p.vendor_id, v.name AS vendor,
       p.qty, p.unit_rate, p.previous_rate, p.change_pct, p.landed_cost, p.source
FROM material_price_history p
JOIN materials m ON m.id = p.material_id
LEFT JOIN vendors v ON v.id = p.vendor_id
WHERE p.is_active;

-- weight = GOOD casting weight (castings − rejected) × unit weight; gross_weight = all castings poured
DROP MATERIALIZED VIEW IF EXISTS reporting.mv_monthly_summary;
DROP VIEW IF EXISTS reporting.fact_production;
CREATE VIEW reporting.fact_production AS
SELECT pe.id AS production_id, pe.entry_no, pe.entry_date AS date, pe.shift, h.heat_no, pe.item_id, i.name AS item,
       i.customer_id, pe.po_line_id, pe.qty, pe.unit_weight,
       ((pe.qty - COALESCE(q.rejected_qty, 0)) * pe.unit_weight)::numeric(16,3) AS weight, pe.moulding_type AS hm_mm,
       COALESCE(q.rejected_qty, 0) AS rejected_qty,
       pe.qty - COALESCE(q.rejected_qty, 0) AS good_qty,
       ((pe.qty - COALESCE(q.rejected_qty, 0)) * pe.unit_weight)::numeric(16,3) AS good_weight,
       pe.weight AS gross_weight
FROM production_entries pe
JOIN items i ON i.id = pe.item_id
LEFT JOIN heats h ON h.id = pe.heat_id
LEFT JOIN (SELECT production_entry_id, SUM(rejected_qty) AS rejected_qty FROM quality_inspections
           WHERE record_status = 'ACTIVE' GROUP BY production_entry_id) q ON q.production_entry_id = pe.id
WHERE pe.status = 'APPROVED' AND pe.record_status = 'ACTIVE';

CREATE OR REPLACE VIEW reporting.fact_quality_inspection AS
SELECT qi.id AS inspection_id, qi.inspection_no, qi.inspection_date AS date, qi.item_id, i.name AS item, i.customer_id,
       h.heat_no, qi.stage, qi.inspected_qty, qi.accepted_qty, qi.rejected_qty, qi.rejected_weight,
       CASE WHEN qi.inspected_qty > 0 THEN ROUND(qi.rejected_qty / qi.inspected_qty * 100, 3) END AS rejection_pct
FROM quality_inspections qi
JOIN items i ON i.id = qi.item_id
LEFT JOIN heats h ON h.id = qi.heat_id
WHERE qi.record_status = 'ACTIVE';

CREATE OR REPLACE VIEW reporting.fact_rejection AS
SELECT r.id AS rejection_id, qi.inspection_date AS date, qi.item_id, i.name AS item, i.customer_id,
       d.code AS defect_code, d.name AS defect, d.category AS defect_category, r.qty, r.weight, r.reason, r.root_cause,
       r.defect_id, qi.id AS inspection_id, qi.inspection_no, qi.stage, h.heat_no, r.corrective_action, qi.unit_weight
FROM rejection_records r
JOIN quality_inspections qi ON qi.id = r.inspection_id AND qi.record_status = 'ACTIVE'
JOIN items i ON i.id = qi.item_id
JOIN defects d ON d.id = r.defect_id
LEFT JOIN heats h ON h.id = qi.heat_id;

CREATE OR REPLACE VIEW reporting.fact_dispatch AS
SELECT dl.id AS dispatch_line_id, d.id AS dispatch_id, d.dispatch_no, d.dispatch_date AS date, d.customer_id,
       c.name AS customer, p.po_number, dl.po_line_id, dl.item_id, i.name AS item, dl.qty, dl.weight,
       d.vehicle_no, d.invoice_no, d.delivery_status, l.committed_date,
       (d.dispatch_date - l.committed_date) AS delay_days,
       CASE WHEN l.committed_date IS NULL THEN 'NO_COMMITMENT'
            WHEN d.dispatch_date < l.committed_date THEN 'EARLY'
            WHEN d.dispatch_date = l.committed_date THEN 'ON_TIME'
            ELSE 'DELAYED' END AS delivery_performance,
       dl.line_value AS sale_value
FROM dispatch_lines dl
JOIN dispatches d ON d.id = dl.dispatch_id AND d.status = 'ACTIVE'
LEFT JOIN customer_po_lines l ON l.id = dl.po_line_id
LEFT JOIN customer_pos p ON p.id = l.po_id
JOIN items i ON i.id = dl.item_id
JOIN customers c ON c.id = d.customer_id;

CREATE OR REPLACE VIEW reporting.po_line_status AS
SELECT v.*, c.name AS customer, i.name AS item
FROM public.v_po_line_progress v
JOIN customers c ON c.id = v.customer_id
JOIN items i ON i.id = v.item_id;

-- Legacy "production dept planning report" pivot source
CREATE OR REPLACE VIEW reporting.pending_production AS
SELECT v.moulding_type AS hm_mm, c.name AS customer, i.name AS item, v.po_number, v.po_date,
       TO_CHAR(v.po_date, 'YYYY-MM') AS po_month, v.committed_date, v.pending_production_qty,
       v.pending_production_weight, v.over_production_qty
FROM public.v_po_line_progress v
JOIN customers c ON c.id = v.customer_id
JOIN items i ON i.id = v.item_id
WHERE v.status NOT IN ('CLOSED', 'CANCELLED');

CREATE OR REPLACE VIEW reporting.safety_incidents AS
SELECT id AS incident_id, incident_date AS date, type, severity, location FROM safety_incidents;

CREATE OR REPLACE VIEW reporting.hr_employee_summary AS
SELECT e.id AS employee_id, e.employee_code, e.designation, d.name AS department, e.report_type, e.salary_type,
       e.status, e.joining_date, e.leaving_date
FROM employees e LEFT JOIN departments d ON d.id = e.department_id WHERE e.deleted_at IS NULL;

CREATE OR REPLACE VIEW reporting.hr_attendance_summary AS
SELECT a.date, e.department_id, a.status, COUNT(*) AS employees, SUM(COALESCE(a.ot_hours, 0)) AS ot_hours
FROM attendance a JOIN employees e ON e.id = a.employee_id
GROUP BY a.date, e.department_id, a.status;

-- Confidential HR (reporting_hr schema, separate role)
CREATE OR REPLACE VIEW reporting_hr.employee_pay AS
SELECT e.id AS employee_id, e.employee_code, e.name, e.designation, e.report_type, e.salary_type, e.status,
       s.effective_from, s.salary_rate, s.rate_unit, s.working_hours, s.ot_type, s.ot_rate, s.transport_allowance,
       e.pf_applicable, e.esi_applicable
FROM employees e
LEFT JOIN LATERAL (SELECT * FROM salary_structures ss WHERE ss.employee_id = e.id ORDER BY ss.effective_from DESC LIMIT 1) s ON TRUE
WHERE e.deleted_at IS NULL;

CREATE OR REPLACE VIEW reporting_hr.attendance AS
SELECT a.date, e.employee_code, e.name, a.status, a.hours_worked, a.ot_hours, a.output_qty
FROM attendance a JOIN employees e ON e.id = a.employee_id;

-- Monthly summary (materialized, refreshed by the API job every 30 minutes)
DROP MATERIALIZED VIEW IF EXISTS reporting.mv_monthly_summary;
CREATE MATERIALIZED VIEW reporting.mv_monthly_summary AS
WITH months AS (
  SELECT DISTINCT date_trunc('month', d)::date AS month
  FROM generate_series(DATE '2024-04-01', DATE '2031-03-01', INTERVAL '1 month') d
),
prod AS (SELECT date_trunc('month', date)::date AS month, SUM(qty) qty, SUM(weight) weight, SUM(good_weight) good_weight
         FROM reporting.fact_production GROUP BY 1),
qual AS (SELECT date_trunc('month', date)::date AS month, SUM(inspected_qty) inspected, SUM(rejected_qty) rejected, SUM(rejected_weight) rejected_weight
         FROM reporting.fact_quality_inspection GROUP BY 1),
disp AS (SELECT date_trunc('month', date)::date AS month, SUM(qty) qty, SUM(weight) weight FROM reporting.fact_dispatch GROUP BY 1),
inw AS (SELECT date_trunc('month', date)::date AS month, SUM(total_amount) value, SUM(taxable_amount) taxable
        FROM reporting.fact_inward WHERE status = 'ACTIVE' GROUP BY 1),
cons AS (SELECT date_trunc('month', date)::date AS month, SUM(qty) qty FROM reporting.fact_consumption WHERE status = 'ACTIVE' GROUP BY 1)
SELECT m.month,
       COALESCE(prod.qty, 0) AS production_qty, COALESCE(prod.weight, 0) AS production_weight,
       COALESCE(prod.good_weight, 0) AS good_weight,
       COALESCE(qual.inspected, 0) AS inspected_qty, COALESCE(qual.rejected, 0) AS rejected_qty,
       COALESCE(qual.rejected_weight, 0) AS rejected_weight,
       COALESCE(disp.qty, 0) AS dispatch_qty, COALESCE(disp.weight, 0) AS dispatch_weight,
       COALESCE(inw.value, 0) AS purchase_value, COALESCE(inw.taxable, 0) AS purchase_taxable,
       COALESCE(cons.qty, 0) AS consumption_qty
FROM months m
LEFT JOIN prod ON prod.month = m.month
LEFT JOIN qual ON qual.month = m.month
LEFT JOIN disp ON disp.month = m.month
LEFT JOIN inw  ON inw.month  = m.month
LEFT JOIN cons ON cons.month = m.month
WHERE m.month <= date_trunc('month', CURRENT_DATE);

CREATE UNIQUE INDEX IF NOT EXISTS mv_monthly_summary_month ON reporting.mv_monthly_summary (month);

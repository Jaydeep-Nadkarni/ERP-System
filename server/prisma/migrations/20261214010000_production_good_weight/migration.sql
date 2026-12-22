-- Production weight counts good castings only (user decision 2026-12-14).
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

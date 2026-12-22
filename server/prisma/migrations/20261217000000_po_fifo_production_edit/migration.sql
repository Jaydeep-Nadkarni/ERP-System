-- Production → customer PO allocation, first-in-first-out: oldest PO of the item is filled first, then the next.
CREATE TABLE "production_po_allocations" (
  "id" SERIAL PRIMARY KEY,
  "production_entry_id" INTEGER NOT NULL REFERENCES "production_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "po_line_id" INTEGER NOT NULL REFERENCES "customer_po_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "qty" DECIMAL(14,3) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "production_po_allocations_production_entry_id_idx" ON "production_po_allocations"("production_entry_id");
CREATE INDEX "production_po_allocations_po_line_id_idx" ON "production_po_allocations"("po_line_id");
ALTER TABLE "production_entries" ADD COLUMN "po_allocated" BOOLEAN NOT NULL DEFAULT false;

-- Correcting a production entry (quantity, heat, date, item) with a reason, kept in the audit trail
INSERT INTO "permissions" ("key", "module", "description")
VALUES ('production.entry.edit', 'production', 'Correct production entries (audited)')
ON CONFLICT ("key") DO NOTHING;
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r.id, p.id FROM "roles" r CROSS JOIN "permissions" p
WHERE r.code IN ('SUPER_ADMIN', 'PRODUCTION_MANAGER') AND p.key = 'production.entry.edit'
ON CONFLICT DO NOTHING;

CREATE OR REPLACE VIEW public.v_po_line_progress AS
WITH basis AS (
  SELECT COALESCE((SELECT value #>> '{}' FROM system_settings WHERE key = 'po.producedBasis'), 'GOOD') AS produced_basis
),
prod AS (
  -- FIFO allocation (2026-12-17): new entries are split across the oldest open PO lines of the item
  -- (production_po_allocations). Older entries keep their single po_line_id link.
  SELECT x.po_line_id, SUM(x.qty) AS gross_qty, SUM(x.rejected_qty) AS rejected_qty
  FROM (
    SELECT CASE WHEN pe.po_allocated THEN a.po_line_id ELSE pe.po_line_id END AS po_line_id,
           CASE WHEN pe.po_allocated THEN a.qty ELSE pe.qty END AS qty,
           COALESCE(rej.rejected_qty, 0) * (CASE WHEN pe.po_allocated THEN a.qty ELSE pe.qty END) / NULLIF(pe.qty, 0) AS rejected_qty
    FROM production_entries pe
    LEFT JOIN production_po_allocations a ON pe.po_allocated AND a.production_entry_id = pe.id
    LEFT JOIN (
      SELECT production_entry_id, SUM(rejected_qty) AS rejected_qty
      FROM quality_inspections WHERE record_status = 'ACTIVE' AND production_entry_id IS NOT NULL
      GROUP BY production_entry_id
    ) rej ON rej.production_entry_id = pe.id
    WHERE pe.status = 'APPROVED' AND pe.record_status = 'ACTIVE'
  ) x
  WHERE x.po_line_id IS NOT NULL
  GROUP BY x.po_line_id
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

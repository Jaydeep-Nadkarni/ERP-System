-- Historical dispatches in the company workbook are often recorded without a customer PO number.
-- A dispatch line may now exist without a PO line; it always carries its own item, and optionally
-- the invoiced line value from the dispatch register.
ALTER TABLE dispatch_lines ADD COLUMN item_id INTEGER;
UPDATE dispatch_lines dl SET item_id = l.item_id FROM customer_po_lines l WHERE l.id = dl.po_line_id;
ALTER TABLE dispatch_lines ALTER COLUMN item_id SET NOT NULL;
ALTER TABLE dispatch_lines ALTER COLUMN po_line_id DROP NOT NULL;
ALTER TABLE dispatch_lines ADD COLUMN line_value DECIMAL(16,2);
ALTER TABLE dispatch_lines ADD CONSTRAINT dispatch_lines_item_id_fkey FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX dispatch_lines_item_id_idx ON dispatch_lines(item_id);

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

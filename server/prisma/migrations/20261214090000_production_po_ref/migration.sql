ALTER TABLE "production_entries" ADD COLUMN "po_ref" VARCHAR(60);
-- backfill from the import remark "PO <number> not in order book"
UPDATE production_entries SET po_ref = left(substring(remarks from 'PO (.+?) not in order book'), 60)
WHERE po_line_id IS NULL AND remarks ~ 'PO .+ not in order book';

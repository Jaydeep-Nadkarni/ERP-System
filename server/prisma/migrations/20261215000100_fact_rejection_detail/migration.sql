-- Rejection facts carry stage, heat, corrective action and ids so analytics can cross-filter (defect ↔ item ↔ heat ↔ stage).
CREATE OR REPLACE VIEW reporting.fact_rejection AS
SELECT r.id AS rejection_id, qi.inspection_date AS date, qi.item_id, i.name AS item, i.customer_id,
       d.code AS defect_code, d.name AS defect, d.category AS defect_category, r.qty, r.weight, r.reason, r.root_cause,
       r.defect_id, qi.id AS inspection_id, qi.inspection_no, qi.stage, h.heat_no, r.corrective_action, qi.unit_weight
FROM rejection_records r
JOIN quality_inspections qi ON qi.id = r.inspection_id AND qi.record_status = 'ACTIVE'
JOIN items i ON i.id = qi.item_id
JOIN defects d ON d.id = r.defect_id
LEFT JOIN heats h ON h.id = qi.heat_id;

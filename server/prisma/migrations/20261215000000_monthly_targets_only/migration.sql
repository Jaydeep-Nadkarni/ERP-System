-- Production targets are one fixed figure per month (company decision 2026-12-15).
-- A DAY target becomes that month's target when the month has none yet; remaining DAY rows are removed.
UPDATE production_targets t SET period_type = 'MONTH', period_start = date_trunc('month', t.period_start)::date
WHERE t.period_type = 'DAY'
  AND NOT EXISTS (SELECT 1 FROM production_targets m WHERE m.period_type = 'MONTH' AND m.period_start = date_trunc('month', t.period_start)::date
                  AND m.moulding_type IS NOT DISTINCT FROM t.moulding_type)
  AND t.id = (SELECT MIN(x.id) FROM production_targets x WHERE x.period_type = 'DAY' AND date_trunc('month', x.period_start) = date_trunc('month', t.period_start)
              AND x.moulding_type IS NOT DISTINCT FROM t.moulding_type);
DELETE FROM production_targets WHERE period_type = 'DAY';
UPDATE production_targets SET period_start = date_trunc('month', period_start)::date WHERE period_start <> date_trunc('month', period_start)::date;

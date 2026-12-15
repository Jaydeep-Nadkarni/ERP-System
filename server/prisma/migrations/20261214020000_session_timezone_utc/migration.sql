-- Business dates are stored as DATE and the API passes UTC-midnight timestamps for date ranges.
-- With the session timezone at Asia/Kolkata, `date BETWEEN <utc midnight> AND …` compared
-- 2026-12-01 00:00 IST (= 30-11 18:30 UTC) and dropped the first day of every range.
DO $$ BEGIN EXECUTE format('ALTER DATABASE %I SET timezone TO %L', current_database(), 'UTC'); END $$;

-- All database sessions use UTC. Timestamps are stored as timestamptz either way, but a UTC
-- session time zone makes every client (app, worker, backups, psql) read instants unambiguously.
-- Display conversion to Asia/Kolkata happens in the application (src/lib/dates.ts).
DO $$
BEGIN
  EXECUTE format('ALTER DATABASE %I SET timezone TO %L', current_database(), 'UTC');
END $$;

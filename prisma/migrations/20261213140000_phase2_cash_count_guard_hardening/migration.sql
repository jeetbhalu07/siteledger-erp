-- N9 hardening (pre-merge review of PR #9): the guard of 20261213130000 used a transaction-local setting that the
-- application role could reset, and it only refused entries written after a count. Now:
-- * the marks live in guard_tx, which only SECURITY DEFINER trigger functions can write (no grants to the app role,
--   RLS on without policies), keyed by the top-level transaction id (pg_current_xact_id(), also inside savepoints);
-- * the guard works in both orders: a transaction that wrote a count cannot insert entries, lines or vouchers, and a
--   transaction that inserted any of them cannot write a count.
-- Rows of committed transactions are inert (a transaction id is never reused); they are small and may be pruned by
-- the owner role.

CREATE TABLE guard_tx (
  xid  xid8 NOT NULL,
  kind text NOT NULL CHECK (kind IN ('cash_count', 'posting')),
  PRIMARY KEY (xid, kind)
);
ALTER TABLE guard_tx ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON guard_tx FROM PUBLIC;
REVOKE ALL ON guard_tx FROM siteledger_app;

CREATE OR REPLACE FUNCTION cash_day_close_mark_tx() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO guard_tx (xid, kind) VALUES (pg_current_xact_id(), 'cash_count') ON CONFLICT DO NOTHING;
  RETURN NULL;
END $$;

CREATE FUNCTION cash_day_close_no_posting() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM guard_tx WHERE xid = pg_current_xact_id() AND kind = 'posting') THEN
    RAISE EXCEPTION 'a cash count cannot share a transaction with entries or adjustments (N9: differences are recorded only)' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER cash_day_close_no_posting BEFORE INSERT OR UPDATE ON cash_day_close
  FOR EACH ROW EXECUTE FUNCTION cash_day_close_no_posting();

CREATE OR REPLACE FUNCTION cash_count_never_posts() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM guard_tx WHERE xid = pg_current_xact_id() AND kind = 'cash_count') THEN
    RAISE EXCEPTION 'a cash count cannot create entries or adjustments (N9: differences are recorded only)' USING ERRCODE = '42501';
  END IF;
  INSERT INTO guard_tx (xid, kind) VALUES (pg_current_xact_id(), 'posting') ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;

REVOKE EXECUTE ON FUNCTION cash_day_close_mark_tx() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION cash_day_close_no_posting() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION cash_count_never_posts() FROM PUBLIC;

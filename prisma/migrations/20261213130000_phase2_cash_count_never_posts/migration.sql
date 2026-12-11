-- N9 (doc 15, ADR-0040): a cash count, its review or its reopening never creates a ledger entry or an entry.
-- Any write to cash_day_close marks its transaction; in a marked transaction no journal entry, journal line or
-- voucher can be inserted. Counts and corrections therefore can never share a transaction, whatever the code does.

CREATE FUNCTION cash_day_close_mark_tx() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('siteledger.cash_count_tx', 'on', true);
  RETURN NULL;
END $$;
CREATE TRIGGER cash_day_close_mark_tx AFTER INSERT OR UPDATE ON cash_day_close
  FOR EACH STATEMENT EXECUTE FUNCTION cash_day_close_mark_tx();

CREATE FUNCTION cash_count_never_posts() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('siteledger.cash_count_tx', true) = 'on' THEN
    RAISE EXCEPTION 'a cash count cannot create entries or adjustments (N9: differences are recorded only)' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER journal_entry_no_cash_count BEFORE INSERT ON journal_entry FOR EACH ROW EXECUTE FUNCTION cash_count_never_posts();
CREATE TRIGGER journal_line_no_cash_count BEFORE INSERT ON journal_line FOR EACH ROW EXECUTE FUNCTION cash_count_never_posts();
CREATE TRIGGER voucher_no_cash_count BEFORE INSERT ON voucher FOR EACH ROW EXECUTE FUNCTION cash_count_never_posts();

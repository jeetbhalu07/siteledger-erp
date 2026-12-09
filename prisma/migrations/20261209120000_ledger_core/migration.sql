-- CreateEnum
CREATE TYPE "BookKind" AS ENUM ('BUSINESS', 'OWNER_PERSONAL');

-- CreateEnum
CREATE TYPE "AccountClass" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE');

-- CreateEnum
CREATE TYPE "AccountStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "FiscalYearStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "PeriodStatus" AS ENUM ('OPEN', 'LOCKED');

-- CreateEnum
CREATE TYPE "VoucherType" AS ENUM ('RECEIPT', 'PAYMENT', 'CONTRA', 'JOURNAL', 'OPENING', 'REVERSAL');

-- CreateEnum
CREATE TYPE "EntryStatus" AS ENUM ('POSTED', 'REVERSED');

-- CreateTable
CREATE TABLE "book" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "kind" "BookKind" NOT NULL,
    "name" TEXT NOT NULL,
    "owner_membership_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "book_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "account" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "book_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "name_gu" TEXT,
    "account_class" "AccountClass" NOT NULL,
    "group_key" TEXT NOT NULL,
    "parent_id" UUID,
    "description" TEXT,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "is_group" BOOLEAN NOT NULL DEFAULT false,
    "status" "AccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_year" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "status" "FiscalYearStatus" NOT NULL DEFAULT 'OPEN',
    "closed_at" TIMESTAMPTZ(3),
    "closed_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fiscal_year_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting_period" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "fiscal_year_id" UUID NOT NULL,
    "period_no" INTEGER NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "status" "PeriodStatus" NOT NULL DEFAULT 'OPEN',
    "locked_at" TIMESTAMPTZ(3),
    "locked_by_id" UUID,

    CONSTRAINT "accounting_period_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_entry" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "book_id" UUID NOT NULL,
    "period_id" UUID NOT NULL,
    "entry_date" DATE NOT NULL,
    "voucher_type" "VoucherType" NOT NULL,
    "voucher_number" TEXT NOT NULL,
    "intent" TEXT NOT NULL,
    "affects_pnl" BOOLEAN NOT NULL,
    "narration" TEXT,
    "source_type" TEXT,
    "source_id" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "line_count" INTEGER NOT NULL,
    "total_amount" DECIMAL(18,2) NOT NULL,
    "status" "EntryStatus" NOT NULL DEFAULT 'POSTED',
    "reversal_of_id" UUID,
    "template_version" TEXT,
    "posted_by_id" UUID NOT NULL,
    "posted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),

    CONSTRAINT "journal_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_line" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "entry_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "account_id" UUID NOT NULL,
    "debit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "site_id" UUID,
    "narration" TEXT,

    CONSTRAINT "journal_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "number_sequence" (
    "organization_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "next" BIGINT NOT NULL,

    CONSTRAINT "number_sequence_pkey" PRIMARY KEY ("organization_id","key")
);

-- CreateIndex
CREATE UNIQUE INDEX "book_organization_id_id_key" ON "book"("organization_id", "id");

-- CreateIndex
CREATE INDEX "account_organization_id_book_id_account_class_idx" ON "account"("organization_id", "book_id", "account_class");

-- CreateIndex
CREATE UNIQUE INDEX "account_organization_id_book_id_code_key" ON "account"("organization_id", "book_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "account_organization_id_id_key" ON "account"("organization_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_year_organization_id_start_date_key" ON "fiscal_year"("organization_id", "start_date");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_year_organization_id_label_key" ON "fiscal_year"("organization_id", "label");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_year_organization_id_id_key" ON "fiscal_year"("organization_id", "id");

-- CreateIndex
CREATE INDEX "accounting_period_organization_id_start_date_idx" ON "accounting_period"("organization_id", "start_date");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_period_fiscal_year_id_period_no_key" ON "accounting_period"("fiscal_year_id", "period_no");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_period_organization_id_id_key" ON "accounting_period"("organization_id", "id");

-- CreateIndex
CREATE INDEX "journal_entry_organization_id_book_id_entry_date_idx" ON "journal_entry"("organization_id", "book_id", "entry_date");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entry_organization_id_idempotency_key_key" ON "journal_entry"("organization_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entry_organization_id_reversal_of_id_key" ON "journal_entry"("organization_id", "reversal_of_id");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entry_organization_id_voucher_type_voucher_number_key" ON "journal_entry"("organization_id", "voucher_type", "voucher_number");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entry_organization_id_id_key" ON "journal_entry"("organization_id", "id");

-- CreateIndex
CREATE INDEX "journal_line_organization_id_account_id_idx" ON "journal_line"("organization_id", "account_id");

-- CreateIndex
CREATE INDEX "journal_line_organization_id_site_id_idx" ON "journal_line"("organization_id", "site_id");

-- CreateIndex
CREATE UNIQUE INDEX "journal_line_entry_id_line_no_key" ON "journal_line"("entry_id", "line_no");

-- CreateIndex
CREATE UNIQUE INDEX "site_organization_id_id_key" ON "site"("organization_id", "id");

-- AddForeignKey
ALTER TABLE "book" ADD CONSTRAINT "book_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account" ADD CONSTRAINT "account_organization_id_book_id_fkey" FOREIGN KEY ("organization_id", "book_id") REFERENCES "book"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account" ADD CONSTRAINT "account_organization_id_parent_id_fkey" FOREIGN KEY ("organization_id", "parent_id") REFERENCES "account"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_year" ADD CONSTRAINT "fiscal_year_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_period" ADD CONSTRAINT "accounting_period_organization_id_fiscal_year_id_fkey" FOREIGN KEY ("organization_id", "fiscal_year_id") REFERENCES "fiscal_year"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entry" ADD CONSTRAINT "journal_entry_organization_id_book_id_fkey" FOREIGN KEY ("organization_id", "book_id") REFERENCES "book"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entry" ADD CONSTRAINT "journal_entry_organization_id_period_id_fkey" FOREIGN KEY ("organization_id", "period_id") REFERENCES "accounting_period"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entry" ADD CONSTRAINT "journal_entry_organization_id_reversal_of_id_fkey" FOREIGN KEY ("organization_id", "reversal_of_id") REFERENCES "journal_entry"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_line" ADD CONSTRAINT "journal_line_organization_id_entry_id_fkey" FOREIGN KEY ("organization_id", "entry_id") REFERENCES "journal_entry"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_line" ADD CONSTRAINT "journal_line_organization_id_account_id_fkey" FOREIGN KEY ("organization_id", "account_id") REFERENCES "account"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_line" ADD CONSTRAINT "journal_line_organization_id_site_id_fkey" FOREIGN KEY ("organization_id", "site_id") REFERENCES "site"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "number_sequence" ADD CONSTRAINT "number_sequence_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ═══════════════════════════════════════════════════════════════════════════════
-- Ledger safeguards (doc 05 "DB-level safeguards" 1–4, 8, 9 + tenant consistency).
-- The application role cannot weaken these: it owns no objects and cannot ALTER/DISABLE triggers.
-- ═══════════════════════════════════════════════════════════════════════════════

-- ── Row-level security: every new table is tenant-scoped ──
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['book','account','fiscal_year','accounting_period','journal_entry','journal_line','number_sequence']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I FOR ALL USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org())', t);
  END LOOP;
END $$;

-- ── Privileges: posted ledger rows are never updated (except entry status) or deleted ──
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE journal_line FROM siteledger_app;
REVOKE DELETE, TRUNCATE ON TABLE journal_entry FROM siteledger_app;
REVOKE DELETE, TRUNCATE ON TABLE fiscal_year, accounting_period FROM siteledger_app;

-- ── Books ──
-- Personal books (ADR-0010) need owner-only row security, built with the personal-book module (Phase 3).
-- Until then they cannot be created, so no personal data can exist without that protection.
ALTER TABLE book ADD CONSTRAINT book_personal_not_enabled CHECK (kind = 'BUSINESS' AND owner_membership_id IS NULL);
CREATE UNIQUE INDEX book_one_business_per_org ON book (organization_id) WHERE kind = 'BUSINESS';

-- ── Lines: non-negative, exactly one side non-zero ──
ALTER TABLE journal_line ADD CONSTRAINT journal_line_one_sided
  CHECK (debit >= 0 AND credit >= 0 AND ((debit = 0) <> (credit = 0)));
ALTER TABLE journal_line ADD CONSTRAINT journal_line_line_no_positive CHECK (line_no >= 1);
ALTER TABLE journal_entry ADD CONSTRAINT journal_entry_control_totals CHECK (line_count >= 2 AND total_amount > 0);
ALTER TABLE journal_entry ADD CONSTRAINT journal_entry_idempotency_key_nonempty CHECK (length(idempotency_key) BETWEEN 8 AND 200);
ALTER TABLE journal_entry ADD CONSTRAINT journal_entry_source_pair
  CHECK ((source_type IS NULL) = (source_id IS NULL));
ALTER TABLE journal_entry ADD CONSTRAINT journal_entry_reversal_type
  CHECK ((voucher_type = 'REVERSAL') = (reversal_of_id IS NOT NULL));
-- One active posting per source document (doc 08 §4 rule 9).
CREATE UNIQUE INDEX journal_entry_one_posted_per_source ON journal_entry (organization_id, source_type, source_id)
  WHERE status = 'POSTED' AND source_type IS NOT NULL;
ALTER TABLE number_sequence ADD CONSTRAINT number_sequence_next_positive CHECK (next >= 1);

-- ── Financial years and periods ──
ALTER TABLE fiscal_year ADD CONSTRAINT fiscal_year_dates CHECK (end_date > start_date AND end_date < start_date + INTERVAL '13 months');
ALTER TABLE accounting_period ADD CONSTRAINT accounting_period_dates CHECK (end_date >= start_date AND period_no BETWEEN 1 AND 12);

CREATE FUNCTION ledger_fiscal_year_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.start_date <> OLD.start_date OR NEW.end_date <> OLD.end_date OR NEW.organization_id <> OLD.organization_id) THEN
    RAISE EXCEPTION 'financial year dates cannot be changed' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM fiscal_year f WHERE f.organization_id = NEW.organization_id AND f.id <> NEW.id
             AND daterange(f.start_date, f.end_date, '[]') && daterange(NEW.start_date, NEW.end_date, '[]')) THEN
    RAISE EXCEPTION 'financial years overlap' USING ERRCODE = '23P01';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER fiscal_year_guard BEFORE INSERT OR UPDATE ON fiscal_year FOR EACH ROW EXECUTE FUNCTION ledger_fiscal_year_guard();

CREATE FUNCTION ledger_period_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE fy fiscal_year%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.start_date <> OLD.start_date OR NEW.end_date <> OLD.end_date
      OR NEW.fiscal_year_id <> OLD.fiscal_year_id OR NEW.period_no <> OLD.period_no OR NEW.organization_id <> OLD.organization_id) THEN
    RAISE EXCEPTION 'period dates cannot be changed' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO fy FROM fiscal_year WHERE id = NEW.fiscal_year_id;
  IF NEW.start_date < fy.start_date OR NEW.end_date > fy.end_date THEN
    RAISE EXCEPTION 'period outside its financial year' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM accounting_period p WHERE p.fiscal_year_id = NEW.fiscal_year_id
       AND daterange(p.start_date, p.end_date, '[]') && daterange(NEW.start_date, NEW.end_date, '[]')) THEN
    RAISE EXCEPTION 'periods overlap' USING ERRCODE = '23P01';
  END IF;
  IF NEW.status = 'OPEN' AND fy.status = 'CLOSED' THEN
    RAISE EXCEPTION 'cannot open a period of a closed financial year' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER accounting_period_guard BEFORE INSERT OR UPDATE ON accounting_period FOR EACH ROW EXECUTE FUNCTION ledger_period_guard();

-- ── Accounts: tree consistency and protection once used ──
CREATE FUNCTION ledger_account_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent account%ROWTYPE; used boolean;
BEGIN
  IF TG_OP IN ('UPDATE','DELETE') THEN
    used := EXISTS (SELECT 1 FROM journal_line l WHERE l.organization_id = OLD.organization_id AND l.account_id = OLD.id);
    IF TG_OP = 'DELETE' THEN
      IF OLD.is_system THEN RAISE EXCEPTION 'system account cannot be deleted' USING ERRCODE = '42501'; END IF;
      IF used THEN RAISE EXCEPTION 'account has postings and cannot be deleted' USING ERRCODE = '42501'; END IF;
      RETURN OLD;
    END IF;
    IF NEW.organization_id <> OLD.organization_id OR NEW.book_id <> OLD.book_id THEN
      RAISE EXCEPTION 'account book cannot be changed' USING ERRCODE = '42501';
    END IF;
    IF NEW.account_class <> OLD.account_class AND (used OR OLD.is_system) THEN
      RAISE EXCEPTION 'account type cannot be changed after posting or on a system account' USING ERRCODE = '42501';
    END IF;
    IF NEW.is_group AND NOT OLD.is_group AND used THEN
      RAISE EXCEPTION 'an account with postings cannot become a group' USING ERRCODE = '42501';
    END IF;
    IF OLD.is_system AND (NEW.is_system IS DISTINCT FROM OLD.is_system OR NEW.code <> OLD.code) THEN
      RAISE EXCEPTION 'system account code is protected' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF NEW.parent_id IS NOT NULL THEN
    SELECT * INTO parent FROM account WHERE organization_id = NEW.organization_id AND id = NEW.parent_id;
    IF parent.book_id <> NEW.book_id OR parent.account_class <> NEW.account_class OR NOT parent.is_group THEN
      RAISE EXCEPTION 'parent must be a group account of the same book and type' USING ERRCODE = '23514';
    END IF;
    IF NEW.parent_id = NEW.id OR EXISTS (
      WITH RECURSIVE up AS (SELECT id, parent_id FROM account WHERE id = NEW.parent_id
                            UNION ALL SELECT a.id, a.parent_id FROM account a JOIN up ON a.id = up.parent_id)
      SELECT 1 FROM up WHERE id = NEW.id) THEN
      RAISE EXCEPTION 'account hierarchy cycle' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER account_guard BEFORE INSERT OR UPDATE OR DELETE ON account FOR EACH ROW EXECUTE FUNCTION ledger_account_guard();

-- ── Entries: period open, date inside period, immutable after posting ──
CREATE FUNCTION ledger_entry_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p accounting_period%ROWTYPE; fy_status "FiscalYearStatus"; orig journal_entry%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'posted entries cannot be deleted; post a reversal' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NOT (OLD.status = 'POSTED' AND NEW.status = 'REVERSED')
       OR (to_jsonb(NEW) - 'status') <> (to_jsonb(OLD) - 'status') THEN
      RAISE EXCEPTION 'posted entries are immutable; post a reversal' USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM journal_entry r WHERE r.organization_id = OLD.organization_id AND r.reversal_of_id = OLD.id) THEN
      RAISE EXCEPTION 'an entry is marked reversed only by posting its reversal' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  -- INSERT
  IF NEW.status <> 'POSTED' THEN
    RAISE EXCEPTION 'new entries must be posted' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO p FROM accounting_period WHERE organization_id = NEW.organization_id AND id = NEW.period_id FOR SHARE;
  SELECT status INTO fy_status FROM fiscal_year WHERE id = p.fiscal_year_id;
  IF NEW.entry_date < p.start_date OR NEW.entry_date > p.end_date THEN
    RAISE EXCEPTION 'entry date is outside its period' USING ERRCODE = '23514';
  END IF;
  IF p.status <> 'OPEN' OR fy_status <> 'OPEN' THEN
    RAISE EXCEPTION 'period is locked' USING ERRCODE = '42501', HINT = 'PERIOD_LOCKED';
  END IF;
  IF NEW.reversal_of_id IS NOT NULL THEN
    SELECT * INTO orig FROM journal_entry WHERE organization_id = NEW.organization_id AND id = NEW.reversal_of_id;
    IF orig.status <> 'POSTED' OR orig.book_id <> NEW.book_id OR orig.reversal_of_id IS NOT NULL THEN
      RAISE EXCEPTION 'only a posted, non-reversal entry of the same book can be reversed' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER journal_entry_guard BEFORE INSERT OR UPDATE OR DELETE ON journal_entry FOR EACH ROW EXECUTE FUNCTION ledger_entry_guard();

-- ── Lines: immutable; account usable and in the entry's book ──
CREATE FUNCTION ledger_line_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE e journal_entry%ROWTYPE; a account%ROWTYPE;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'posted journal lines are immutable' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO e FROM journal_entry WHERE organization_id = NEW.organization_id AND id = NEW.entry_id;
  SELECT * INTO a FROM account WHERE organization_id = NEW.organization_id AND id = NEW.account_id;
  IF e.status <> 'POSTED' THEN
    RAISE EXCEPTION 'lines cannot be added to a reversed entry' USING ERRCODE = '42501';
  END IF;
  IF a.book_id <> e.book_id THEN
    RAISE EXCEPTION 'line account belongs to another book' USING ERRCODE = '23514';
  END IF;
  IF a.status <> 'ACTIVE' OR a.is_group THEN
    RAISE EXCEPTION 'account % cannot receive postings (inactive or group)', a.code USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER journal_line_guard BEFORE INSERT OR UPDATE OR DELETE ON journal_line FOR EACH ROW EXECUTE FUNCTION ledger_line_guard();

-- ── Deferred check at commit: balanced, ≥ 2 lines, matches control totals, P&L guard ──
CREATE FUNCTION ledger_entry_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE e journal_entry%ROWTYPE; v_count int; v_dr numeric; v_cr numeric; v_pnl int; v_entry uuid; v_org uuid;
BEGIN
  IF TG_TABLE_NAME = 'journal_entry' THEN v_entry := NEW.id; ELSE v_entry := NEW.entry_id; END IF;
  v_org := NEW.organization_id;
  SELECT * INTO e FROM journal_entry WHERE organization_id = v_org AND id = v_entry;
  SELECT count(*), COALESCE(sum(l.debit), 0), COALESCE(sum(l.credit), 0),
         count(*) FILTER (WHERE a.account_class IN ('INCOME','EXPENSE'))
    INTO v_count, v_dr, v_cr, v_pnl
    FROM journal_line l JOIN account a ON a.organization_id = l.organization_id AND a.id = l.account_id
   WHERE l.organization_id = v_org AND l.entry_id = v_entry;
  IF v_count < 2 THEN
    RAISE EXCEPTION 'entry % has fewer than two lines', e.voucher_number USING ERRCODE = '23514', HINT = 'LEDGER_TOO_FEW_LINES';
  END IF;
  IF v_dr <> v_cr THEN
    RAISE EXCEPTION 'entry % is not balanced (debit % <> credit %)', e.voucher_number, v_dr, v_cr USING ERRCODE = '23514', HINT = 'LEDGER_UNBALANCED';
  END IF;
  IF v_count <> e.line_count OR v_dr <> e.total_amount THEN
    RAISE EXCEPTION 'entry % lines do not match its control totals', e.voucher_number USING ERRCODE = '23514', HINT = 'LEDGER_CONTROL_TOTALS';
  END IF;
  IF NOT e.affects_pnl AND v_pnl > 0 THEN
    RAISE EXCEPTION 'entry % (intent %) may not touch income or expense accounts', e.voucher_number, e.intent USING ERRCODE = '23514', HINT = 'LEDGER_PNL_GUARD';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER journal_entry_balanced AFTER INSERT ON journal_entry
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ledger_entry_balanced();
CREATE CONSTRAINT TRIGGER journal_line_balanced AFTER INSERT ON journal_line
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ledger_entry_balanced();

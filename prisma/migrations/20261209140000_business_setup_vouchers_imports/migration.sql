-- CreateEnum
CREATE TYPE "LegalStructure" AS ENUM ('PROPRIETORSHIP', 'PARTNERSHIP', 'LLP', 'PRIVATE_LIMITED');

-- CreateEnum
CREATE TYPE "OwnerRole" AS ENUM ('PROPRIETOR', 'PARTNER', 'DESIGNATED_PARTNER', 'DIRECTOR', 'SHAREHOLDER');

-- CreateEnum
CREATE TYPE "BankAccountKind" AS ENUM ('SAVINGS', 'CURRENT', 'OVERDRAFT', 'CASH_CREDIT', 'OTHER');

-- CreateEnum
CREATE TYPE "VoucherStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'POSTED', 'REVERSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ImportKind" AS ENUM ('OPENING_BALANCES', 'HISTORICAL_TRANSACTIONS');

-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('STAGED', 'VALIDATED', 'APPROVED', 'COMMITTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ImportRowStatus" AS ENUM ('VALID', 'ERROR', 'DUPLICATE');

-- CreateTable
CREATE TABLE "business_profile" (
    "organization_id" UUID NOT NULL,
    "legal_name" TEXT,
    "trade_name" TEXT,
    "legal_structure" "LegalStructure",
    "pan" TEXT,
    "registration_no" TEXT,
    "address_line1" TEXT,
    "address_line2" TEXT,
    "city" TEXT,
    "district" TEXT,
    "state" TEXT,
    "pincode" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "base_currency" TEXT NOT NULL DEFAULT 'INR',
    "updated_by_id" UUID,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "business_profile_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "business_owner" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "name_gu" TEXT,
    "role" "OwnerRole" NOT NULL,
    "profit_share_pct" DECIMAL(7,4),
    "membership_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "business_owner_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "account_role_map" (
    "organization_id" UUID NOT NULL,
    "book_id" UUID NOT NULL,
    "role" TEXT NOT NULL,
    "account_id" UUID NOT NULL,

    CONSTRAINT "account_role_map_pkey" PRIMARY KEY ("organization_id","book_id","role")
);

-- CreateTable
CREATE TABLE "bank_account" (
    "account_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "bank_name" TEXT NOT NULL,
    "branch" TEXT,
    "kind" "BankAccountKind" NOT NULL DEFAULT 'CURRENT',
    "account_last4" TEXT,
    "ifsc" TEXT,

    CONSTRAINT "bank_account_pkey" PRIMARY KEY ("account_id")
);

-- CreateTable
CREATE TABLE "voucher" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "book_id" UUID NOT NULL,
    "voucher_type" "VoucherType" NOT NULL,
    "intent" TEXT NOT NULL,
    "status" "VoucherStatus" NOT NULL DEFAULT 'DRAFT',
    "voucher_date" DATE NOT NULL,
    "narration" TEXT,
    "counterparty" TEXT,
    "reference_no" TEXT,
    "total_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "journal_entry_id" UUID,
    "reversal_entry_id" UUID,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "submitted_by_id" UUID,
    "submitted_at" TIMESTAMPTZ(3),
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "posted_by_id" UUID,
    "posted_at" TIMESTAMPTZ(3),
    "closed_by_id" UUID,
    "closed_at" TIMESTAMPTZ(3),
    "close_reason" TEXT,
    "import_batch_id" UUID,

    CONSTRAINT "voucher_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "voucher_line" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "voucher_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "account_id" UUID NOT NULL,
    "debit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "site_id" UUID,
    "narration" TEXT,

    CONSTRAINT "voucher_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_batch" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "kind" "ImportKind" NOT NULL,
    "status" "ImportStatus" NOT NULL DEFAULT 'STAGED',
    "file_name" TEXT NOT NULL,
    "file_sha256" TEXT NOT NULL,
    "attachment_id" UUID,
    "mapping" JSONB NOT NULL,
    "as_of_date" DATE,
    "row_count" INTEGER NOT NULL DEFAULT 0,
    "error_count" INTEGER NOT NULL DEFAULT 0,
    "duplicate_count" INTEGER NOT NULL DEFAULT 0,
    "summary" JSONB,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "committed_by_id" UUID,
    "committed_at" TIMESTAMPTZ(3),
    "voucher_id" UUID,

    CONSTRAINT "import_batch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_row" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "row_no" INTEGER NOT NULL,
    "raw" JSONB NOT NULL,
    "normalized" JSONB,
    "status" "ImportRowStatus" NOT NULL,
    "errors" JSONB,
    "fingerprint" TEXT NOT NULL,

    CONSTRAINT "import_row_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "business_owner_organization_id_idx" ON "business_owner"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "business_owner_organization_id_id_key" ON "business_owner"("organization_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "bank_account_organization_id_account_id_key" ON "bank_account"("organization_id", "account_id");

-- CreateIndex
CREATE INDEX "voucher_organization_id_status_voucher_date_idx" ON "voucher"("organization_id", "status", "voucher_date");

-- CreateIndex
CREATE UNIQUE INDEX "voucher_organization_id_id_key" ON "voucher"("organization_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "voucher_organization_id_journal_entry_id_key" ON "voucher"("organization_id", "journal_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "voucher_organization_id_reversal_entry_id_key" ON "voucher"("organization_id", "reversal_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "voucher_line_voucher_id_line_no_key" ON "voucher_line"("voucher_id", "line_no");

-- CreateIndex
CREATE INDEX "import_batch_organization_id_created_at_idx" ON "import_batch"("organization_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "import_batch_organization_id_id_key" ON "import_batch"("organization_id", "id");

-- CreateIndex
CREATE INDEX "import_row_organization_id_fingerprint_idx" ON "import_row"("organization_id", "fingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "import_row_batch_id_row_no_key" ON "import_row"("batch_id", "row_no");

-- AddForeignKey
ALTER TABLE "business_profile" ADD CONSTRAINT "business_profile_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_owner" ADD CONSTRAINT "business_owner_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account_role_map" ADD CONSTRAINT "account_role_map_organization_id_book_id_fkey" FOREIGN KEY ("organization_id", "book_id") REFERENCES "book"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account_role_map" ADD CONSTRAINT "account_role_map_organization_id_account_id_fkey" FOREIGN KEY ("organization_id", "account_id") REFERENCES "account"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_account" ADD CONSTRAINT "bank_account_organization_id_account_id_fkey" FOREIGN KEY ("organization_id", "account_id") REFERENCES "account"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voucher" ADD CONSTRAINT "voucher_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voucher" ADD CONSTRAINT "voucher_organization_id_book_id_fkey" FOREIGN KEY ("organization_id", "book_id") REFERENCES "book"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voucher" ADD CONSTRAINT "voucher_organization_id_journal_entry_id_fkey" FOREIGN KEY ("organization_id", "journal_entry_id") REFERENCES "journal_entry"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voucher" ADD CONSTRAINT "voucher_organization_id_reversal_entry_id_fkey" FOREIGN KEY ("organization_id", "reversal_entry_id") REFERENCES "journal_entry"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voucher_line" ADD CONSTRAINT "voucher_line_organization_id_voucher_id_fkey" FOREIGN KEY ("organization_id", "voucher_id") REFERENCES "voucher"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voucher_line" ADD CONSTRAINT "voucher_line_organization_id_account_id_fkey" FOREIGN KEY ("organization_id", "account_id") REFERENCES "account"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voucher_line" ADD CONSTRAINT "voucher_line_organization_id_site_id_fkey" FOREIGN KEY ("organization_id", "site_id") REFERENCES "site"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_batch" ADD CONSTRAINT "import_batch_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_row" ADD CONSTRAINT "import_row_organization_id_batch_id_fkey" FOREIGN KEY ("organization_id", "batch_id") REFERENCES "import_batch"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ═══════════════ Safeguards for business setup, vouchers and imports ═══════════════
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['business_profile','business_owner','account_role_map','bank_account','voucher','voucher_line','import_batch','import_row']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I FOR ALL USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org())', t);
  END LOOP;
END $$;

ALTER TABLE business_profile ADD CONSTRAINT business_profile_inr CHECK (base_currency = 'INR');
ALTER TABLE business_profile ADD CONSTRAINT business_profile_pan_format CHECK (pan IS NULL OR pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$');
ALTER TABLE business_profile ADD CONSTRAINT business_profile_pincode_format CHECK (pincode IS NULL OR pincode ~ '^[1-9][0-9]{5}$');
ALTER TABLE business_owner ADD CONSTRAINT business_owner_share_range CHECK (profit_share_pct IS NULL OR (profit_share_pct > 0 AND profit_share_pct <= 100));
ALTER TABLE bank_account ADD CONSTRAINT bank_account_last4 CHECK (account_last4 IS NULL OR account_last4 ~ '^[0-9]{4}$');
ALTER TABLE bank_account ADD CONSTRAINT bank_account_ifsc CHECK (ifsc IS NULL OR ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$');
ALTER TABLE voucher_line ADD CONSTRAINT voucher_line_one_sided CHECK (debit >= 0 AND credit >= 0 AND ((debit = 0) <> (credit = 0)));
ALTER TABLE voucher ADD CONSTRAINT voucher_posted_has_entry CHECK (status NOT IN ('POSTED','REVERSED') OR journal_entry_id IS NOT NULL);
ALTER TABLE voucher ADD CONSTRAINT voucher_reversed_has_reversal CHECK (status <> 'REVERSED' OR reversal_entry_id IS NOT NULL);
ALTER TABLE voucher ADD CONSTRAINT voucher_not_reversal_type CHECK (voucher_type <> 'REVERSAL');
ALTER TABLE import_batch ADD CONSTRAINT import_batch_sha CHECK (file_sha256 ~ '^[0-9a-f]{64}$');
-- The same file cannot be staged twice for the same purpose while an earlier batch is still live.
CREATE UNIQUE INDEX import_batch_one_live_per_file ON import_batch (organization_id, kind, file_sha256) WHERE status <> 'CANCELLED';
-- Only one live opening-balance posting per book: prevents counting opening balances twice (reverse to redo).
CREATE UNIQUE INDEX journal_entry_one_opening_per_book ON journal_entry (organization_id, book_id)
  WHERE voucher_type = 'OPENING' AND status = 'POSTED';

-- Role map and bank details must point at accounts of the right book / group.
CREATE FUNCTION ledger_role_map_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM account a WHERE a.organization_id = NEW.organization_id AND a.id = NEW.account_id
                 AND a.book_id = NEW.book_id AND NOT a.is_group) THEN
    RAISE EXCEPTION 'role must map to a postable account of the same book' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER account_role_map_guard BEFORE INSERT OR UPDATE ON account_role_map FOR EACH ROW EXECUTE FUNCTION ledger_role_map_guard();

CREATE FUNCTION ledger_bank_account_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM account a WHERE a.organization_id = NEW.organization_id AND a.id = NEW.account_id AND a.group_key = 'bank') THEN
    RAISE EXCEPTION 'bank details belong to a bank-group account' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bank_account_guard BEFORE INSERT OR UPDATE ON bank_account FOR EACH ROW EXECUTE FUNCTION ledger_bank_account_guard();

-- Voucher lifecycle: allowed transitions only; posted/closed vouchers and their lines are frozen.
CREATE FUNCTION voucher_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ok boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'DRAFT' THEN RAISE EXCEPTION 'only drafts can be deleted' USING ERRCODE = '42501'; END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status NOT IN ('DRAFT') THEN RAISE EXCEPTION 'vouchers start as drafts' USING ERRCODE = '23514'; END IF;
    RETURN NEW;
  END IF;
  IF OLD.status IN ('POSTED','REVERSED','CANCELLED') THEN
    IF NOT (OLD.status = 'POSTED' AND NEW.status = 'REVERSED') OR
       (to_jsonb(NEW) - ARRAY['status','reversal_entry_id','closed_by_id','closed_at','close_reason','updated_at','version'])
         <> (to_jsonb(OLD) - ARRAY['status','reversal_entry_id','closed_by_id','closed_at','close_reason','updated_at','version']) THEN
      RAISE EXCEPTION 'posted or closed vouchers cannot be changed' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  ok := NEW.status = OLD.status
     OR (OLD.status = 'DRAFT' AND NEW.status IN ('PENDING_APPROVAL','APPROVED','POSTED','CANCELLED'))
     OR (OLD.status = 'PENDING_APPROVAL' AND NEW.status IN ('DRAFT','APPROVED','CANCELLED'))
     OR (OLD.status = 'APPROVED' AND NEW.status IN ('POSTED','DRAFT','CANCELLED'));
  IF NOT ok THEN
    RAISE EXCEPTION 'invalid voucher status change % → %', OLD.status, NEW.status USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER voucher_guard BEFORE INSERT OR UPDATE OR DELETE ON voucher FOR EACH ROW EXECUTE FUNCTION voucher_guard();

CREATE FUNCTION voucher_line_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st "VoucherStatus";
BEGIN
  SELECT status INTO st FROM voucher WHERE organization_id = COALESCE(NEW.organization_id, OLD.organization_id)
    AND id = COALESCE(NEW.voucher_id, OLD.voucher_id);
  -- Lines change only while the voucher is a draft (cascade delete of a draft is allowed).
  IF st IS NOT NULL AND st <> 'DRAFT' THEN
    RAISE EXCEPTION 'voucher lines can be changed only in a draft' USING ERRCODE = '42501';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER voucher_line_guard BEFORE INSERT OR UPDATE OR DELETE ON voucher_line FOR EACH ROW EXECUTE FUNCTION voucher_line_guard();

-- Committed import batches and their rows are frozen.
CREATE FUNCTION import_batch_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'import batches are kept; cancel instead' USING ERRCODE = '42501'; END IF;
  IF OLD.status IN ('COMMITTED','CANCELLED') THEN
    RAISE EXCEPTION 'committed or cancelled import batches cannot be changed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER import_batch_guard BEFORE UPDATE OR DELETE ON import_batch FOR EACH ROW EXECUTE FUNCTION import_batch_guard();
REVOKE TRUNCATE ON TABLE voucher, voucher_line, import_batch, import_row FROM siteledger_app;

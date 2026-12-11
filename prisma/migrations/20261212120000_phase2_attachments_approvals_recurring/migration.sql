-- CreateEnum
CREATE TYPE "RecurringFrequency" AS ENUM ('MONTHLY', 'WEEKLY');

-- CreateEnum
CREATE TYPE "RecurringStatus" AS ENUM ('ACTIVE', 'PAUSED', 'ENDED');

-- AlterTable
ALTER TABLE "attachment" ADD COLUMN     "taken_at" TEXT;

-- AlterTable
ALTER TABLE "voucher" ADD COLUMN     "approved_fingerprint" TEXT,
ADD COLUMN     "recurring_template_id" UUID;

-- CreateTable
CREATE TABLE "approval_rule" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "intent" TEXT,
    "min_amount" DECIMAL(18,2),
    "category_id" UUID,
    "site_id" UUID,
    "require_document" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "approval_rule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recurring_template" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "intent" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "site_id" UUID,
    "frequency" "RecurringFrequency" NOT NULL,
    "day_of_month" INTEGER,
    "weekday" INTEGER,
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "next_run_date" DATE,
    "status" "RecurringStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by_id" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "recurring_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recurring_occurrence" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "occurrence_date" DATE NOT NULL,
    "voucher_id" UUID,
    "status" TEXT NOT NULL,
    "error" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recurring_occurrence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "approval_rule_organization_id_is_active_idx" ON "approval_rule"("organization_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "approval_rule_organization_id_id_key" ON "approval_rule"("organization_id", "id");

-- CreateIndex
CREATE INDEX "recurring_template_status_next_run_date_idx" ON "recurring_template"("status", "next_run_date");

-- CreateIndex
CREATE UNIQUE INDEX "recurring_template_organization_id_id_key" ON "recurring_template"("organization_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "recurring_occurrence_template_id_occurrence_date_key" ON "recurring_occurrence"("template_id", "occurrence_date");

-- CreateIndex
CREATE UNIQUE INDEX "recurring_occurrence_organization_id_voucher_id_key" ON "recurring_occurrence"("organization_id", "voucher_id");

-- AddForeignKey
ALTER TABLE "voucher" ADD CONSTRAINT "voucher_organization_id_recurring_template_id_fkey" FOREIGN KEY ("organization_id", "recurring_template_id") REFERENCES "recurring_template"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_rule" ADD CONSTRAINT "approval_rule_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_rule" ADD CONSTRAINT "approval_rule_organization_id_category_id_fkey" FOREIGN KEY ("organization_id", "category_id") REFERENCES "entry_category"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_rule" ADD CONSTRAINT "approval_rule_organization_id_site_id_fkey" FOREIGN KEY ("organization_id", "site_id") REFERENCES "site"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_template" ADD CONSTRAINT "recurring_template_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_template" ADD CONSTRAINT "recurring_template_organization_id_site_id_fkey" FOREIGN KEY ("organization_id", "site_id") REFERENCES "site"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_occurrence" ADD CONSTRAINT "recurring_occurrence_organization_id_template_id_fkey" FOREIGN KEY ("organization_id", "template_id") REFERENCES "recurring_template"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_occurrence" ADD CONSTRAINT "recurring_occurrence_organization_id_voucher_id_fkey" FOREIGN KEY ("organization_id", "voucher_id") REFERENCES "voucher"("organization_id", "id") ON DELETE SET NULL ("voucher_id") ON UPDATE CASCADE;


-- A deleted draft keeps its occurrence row (voucher_id becomes NULL), so that date is never generated again.

-- ───────────── Row-level security ─────────────
ALTER TABLE approval_rule ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON approval_rule FOR ALL USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());
ALTER TABLE recurring_template ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON recurring_template FOR ALL USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());
ALTER TABLE recurring_occurrence ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON recurring_occurrence FOR ALL USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

-- Rules and templates are kept (switched off / ended), occurrences are history.
CREATE TRIGGER approval_rule_guard BEFORE DELETE ON approval_rule FOR EACH ROW EXECUTE FUNCTION keep_master_record();
CREATE TRIGGER recurring_template_guard BEFORE DELETE ON recurring_template FOR EACH ROW EXECUTE FUNCTION keep_master_record();
CREATE TRIGGER recurring_occurrence_guard BEFORE DELETE ON recurring_occurrence FOR EACH ROW EXECUTE FUNCTION keep_master_record();

-- ───────────── CHECK constraints ─────────────
ALTER TABLE approval_rule ADD CONSTRAINT approval_rule_min_amount CHECK (min_amount IS NULL OR min_amount > 0);
ALTER TABLE approval_rule ADD CONSTRAINT approval_rule_intent CHECK (intent IS NULL OR intent IN ('MONEY_IN','MONEY_OUT','TRANSFER','OWNER_CAPITAL_IN','OWNER_DRAWINGS','OWNER_PAID_EXPENSE','OWNER_REIMBURSE','MANUAL_JOURNAL'));
ALTER TABLE recurring_template ADD CONSTRAINT recurring_template_intent CHECK (intent IN ('MONEY_OUT','MONEY_IN'));
ALTER TABLE recurring_template ADD CONSTRAINT recurring_template_schedule CHECK (
  (frequency = 'MONTHLY' AND day_of_month BETWEEN 1 AND 31 AND weekday IS NULL) OR
  (frequency = 'WEEKLY' AND weekday BETWEEN 0 AND 6 AND day_of_month IS NULL));
ALTER TABLE recurring_template ADD CONSTRAINT recurring_template_dates CHECK (end_date IS NULL OR end_date >= start_date);
ALTER TABLE recurring_occurrence ADD CONSTRAINT recurring_occurrence_status CHECK (status IN ('CREATED','FAILED') AND (status <> 'FAILED' OR error IS NOT NULL));
ALTER TABLE attachment ADD CONSTRAINT attachment_taken_at CHECK (taken_at IS NULL OR taken_at ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}$');
-- Segregation of duties: an approved entry was approved by someone other than the person who prepared it.
-- The only exception is an imported opening balance: it is approved as a batch (import_batch.approved_by_id), behind
-- gate G6, with its own reviewer/approver separation for extracted data (src/modules/imports/service.ts). The trigger
-- voucher_import_provenance below makes that provenance impossible to attach to any other entry.
ALTER TABLE voucher ADD CONSTRAINT voucher_approval_sod CHECK (
  status <> 'APPROVED'
  OR (intent = 'OPENING_BALANCE' AND import_batch_id IS NOT NULL AND approved_by_id IS NOT NULL)
  OR (approved_by_id IS NOT NULL AND approved_by_id <> created_by_id)
);
-- One entry per import batch.
CREATE UNIQUE INDEX voucher_import_batch_unique ON voucher (organization_id, import_batch_id) WHERE import_batch_id IS NOT NULL;

-- Import provenance cannot be forged: it is set only when the entry is created, only on an opening balance, only from
-- an APPROVED batch of the same organization; it never changes afterwards; and an imported entry can only be marked
-- approved by the person who approved its batch.
CREATE FUNCTION voucher_import_provenance() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE b_status text; b_approver uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.import_batch_id IS DISTINCT FROM OLD.import_batch_id THEN
    RAISE EXCEPTION 'the import batch of an entry cannot be changed' USING ERRCODE = '42501';
  END IF;
  IF NEW.import_batch_id IS NULL THEN RETURN NEW; END IF;
  IF NEW.intent <> 'OPENING_BALANCE' THEN
    RAISE EXCEPTION 'only opening balances come from an import batch' USING ERRCODE = '23514';
  END IF;
  SELECT status::text, approved_by_id INTO b_status, b_approver FROM import_batch
  WHERE id = NEW.import_batch_id AND organization_id = NEW.organization_id;
  IF TG_OP = 'INSERT' AND (b_status IS DISTINCT FROM 'APPROVED' OR b_approver IS NULL) THEN
    RAISE EXCEPTION 'an entry can come only from an approved import batch' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'APPROVED' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'APPROVED')
     AND (b_approver IS NULL OR NEW.approved_by_id IS DISTINCT FROM b_approver) THEN
    RAISE EXCEPTION 'an imported entry is approved only by the approver of its batch' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER voucher_import_provenance BEFORE INSERT OR UPDATE ON voucher FOR EACH ROW EXECUTE FUNCTION voucher_import_provenance();

-- ───────────── Approval freeze ─────────────
-- While an entry waits for approval or is approved, its money details cannot change; it must go back to a draft
-- (which clears the approval) first. Lines are already frozen outside drafts (voucher_line_guard).
CREATE FUNCTION voucher_approval_freeze() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status IN ('PENDING_APPROVAL','APPROVED') AND NEW.status = OLD.status AND (
       NEW.total_amount IS DISTINCT FROM OLD.total_amount OR NEW.voucher_date IS DISTINCT FROM OLD.voucher_date
    OR NEW.intent IS DISTINCT FROM OLD.intent OR NEW.book_id IS DISTINCT FROM OLD.book_id
    OR NEW.category_id IS DISTINCT FROM OLD.category_id OR NEW.site_id IS DISTINCT FROM OLD.site_id
    OR NEW.party_id IS DISTINCT FROM OLD.party_id OR NEW.payment_mode IS DISTINCT FROM OLD.payment_mode
    OR NEW.counterparty IS DISTINCT FROM OLD.counterparty OR NEW.created_by_id IS DISTINCT FROM OLD.created_by_id
    OR (OLD.status = 'APPROVED' AND NEW.approved_fingerprint IS DISTINCT FROM OLD.approved_fingerprint)) THEN
    RAISE EXCEPTION 'an entry waiting for approval or approved cannot be changed; return it to a draft first' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER voucher_approval_freeze BEFORE UPDATE ON voucher FOR EACH ROW EXECUTE FUNCTION voucher_approval_freeze();

-- ───────────── Entry documents are kept once the entry leaves draft ─────────────
CREATE FUNCTION attachment_entry_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st "VoucherStatus";
BEGIN
  IF OLD.owner_type = 'voucher' AND OLD.owner_id IS NOT NULL AND (
       NEW.deleted_at IS DISTINCT FROM OLD.deleted_at OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
    OR NEW.owner_type IS DISTINCT FROM OLD.owner_type OR NEW.storage_key IS DISTINCT FROM OLD.storage_key
    OR NEW.sha256 IS DISTINCT FROM OLD.sha256) THEN
    SELECT status INTO st FROM voucher WHERE organization_id = OLD.organization_id AND id = OLD.owner_id::uuid;
    IF st IS NOT NULL AND st <> 'DRAFT' THEN
      RAISE EXCEPTION 'documents of an entry that is no longer a draft are kept' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER attachment_entry_guard BEFORE UPDATE ON attachment FOR EACH ROW EXECUTE FUNCTION attachment_entry_guard();

-- ───────────── Worker: which templates are due (ids only, across organizations) ─────────────
CREATE FUNCTION recurring_due(p_date date) RETURNS TABLE (organization_id uuid, template_id uuid, created_by_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT t.organization_id, t.id, t.created_by_id FROM recurring_template t
  JOIN organization o ON o.id = t.organization_id AND o.status = 'ACTIVE' -- suspended organizations get no drafts
  WHERE t.status = 'ACTIVE' AND t.next_run_date IS NOT NULL AND t.next_run_date <= p_date
  ORDER BY t.next_run_date, t.id
$$;
REVOKE ALL ON FUNCTION recurring_due(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION recurring_due(date) TO siteledger_app;

-- ───────────── Permissions for existing system roles ─────────────
INSERT INTO role_permission (organization_id, role_id, permission)
SELECT r.organization_id, r.id, p.permission
FROM role r
JOIN (VALUES
  ('super_admin','approval.rules.manage'),('super_admin','recurring.manage'),
  ('owner','approval.rules.manage'),('owner','recurring.manage'),
  ('accountant','recurring.manage')
) AS p(role_key, permission) ON p.role_key = r.key
WHERE r.is_system
ON CONFLICT DO NOTHING;

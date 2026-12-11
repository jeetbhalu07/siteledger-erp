-- Phase 2 Package 4 (P2-M8, P2-M9): Daily Rojmel, day close (cash count) and supervisor cash custody.
-- ADR-0037 (supervisor cash), ADR-0040 (day close). N9 unresolved: a day close RECORDS a difference only; nothing here
-- creates, links to or posts any entry.

-- CreateEnum
CREATE TYPE "DayCloseStatus" AS ENUM ('SUBMITTED', 'REVIEWED', 'REOPENED');

-- AlterTable
ALTER TABLE "account" ADD COLUMN     "custodian_membership_id" UUID;

-- CreateTable
CREATE TABLE "cash_day_close" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "close_date" DATE NOT NULL,
    "status" "DayCloseStatus" NOT NULL DEFAULT 'SUBMITTED',
    "expected_amount" DECIMAL(18,2) NOT NULL,
    "counted_amount" DECIMAL(18,2) NOT NULL,
    "difference" DECIMAL(18,2) NOT NULL,
    "ledger_fingerprint" TEXT NOT NULL,
    "explanation" TEXT,
    "notes" TEXT,
    "submitted_by_id" UUID NOT NULL,
    "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "review_note" TEXT,
    "reopened_by_id" UUID,
    "reopened_at" TIMESTAMPTZ(3),
    "reopen_reason" TEXT,

    CONSTRAINT "cash_day_close_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cash_day_close_organization_id_account_id_close_date_idx" ON "cash_day_close"("organization_id", "account_id", "close_date");

-- CreateIndex
CREATE INDEX "cash_day_close_organization_id_close_date_idx" ON "cash_day_close"("organization_id", "close_date");

-- CreateIndex
CREATE UNIQUE INDEX "cash_day_close_organization_id_id_key" ON "cash_day_close"("organization_id", "id");

-- AddForeignKey
ALTER TABLE "account" ADD CONSTRAINT "account_custodian_membership_id_fkey" FOREIGN KEY ("custodian_membership_id") REFERENCES "membership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_day_close" ADD CONSTRAINT "cash_day_close_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_day_close" ADD CONSTRAINT "cash_day_close_organization_id_account_id_fkey" FOREIGN KEY ("organization_id", "account_id") REFERENCES "account"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ───────────── Supervisor cash custody (ADR-0037) ─────────────
-- Only a cash account (not a heading) can have a custodian; one custody account per member.
ALTER TABLE account ADD CONSTRAINT account_custodian_cash_only CHECK (
  custodian_membership_id IS NULL OR (group_key = 'cash' AND NOT is_group)
);
CREATE UNIQUE INDEX account_custodian_unique ON account (organization_id, custodian_membership_id) WHERE custodian_membership_id IS NOT NULL;

-- The custodian is a member of the same organization, is set when the account is created and never changes: cash
-- held by one person is never silently re-labelled as someone else's (a hand-over is a transfer entry).
CREATE FUNCTION account_custodian_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.custodian_membership_id IS DISTINCT FROM OLD.custodian_membership_id THEN
    RAISE EXCEPTION 'the holder of a cash account cannot be changed' USING ERRCODE = '42501';
  END IF;
  IF NEW.custodian_membership_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM membership m WHERE m.id = NEW.custodian_membership_id AND m.organization_id = NEW.organization_id
  ) THEN
    RAISE EXCEPTION 'the holder must be a member of this organization' USING ERRCODE = '23503';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER account_custodian_guard BEFORE INSERT OR UPDATE OF custodian_membership_id ON account
  FOR EACH ROW EXECUTE FUNCTION account_custodian_guard();

-- ───────────── Day close (P2-M8, ADR-0040) ─────────────
ALTER TABLE cash_day_close ADD CONSTRAINT cash_day_close_difference CHECK (difference = counted_amount - expected_amount);
ALTER TABLE cash_day_close ADD CONSTRAINT cash_day_close_counted_nonneg CHECK (counted_amount >= 0);
-- A difference always carries an explanation (N9: recorded, never adjusted automatically).
ALTER TABLE cash_day_close ADD CONSTRAINT cash_day_close_explained CHECK (difference = 0 OR char_length(btrim(coalesce(explanation, ''))) >= 3);
ALTER TABLE cash_day_close ADD CONSTRAINT cash_day_close_review_sod CHECK (reviewed_by_id IS NULL OR reviewed_by_id <> submitted_by_id);
ALTER TABLE cash_day_close ADD CONSTRAINT cash_day_close_state CHECK (
  (status = 'SUBMITTED' AND reviewed_by_id IS NULL AND reopened_by_id IS NULL)
  OR (status = 'REVIEWED' AND reviewed_by_id IS NOT NULL AND reviewed_at IS NOT NULL AND reopened_by_id IS NULL)
  OR (status = 'REOPENED' AND reopened_by_id IS NOT NULL AND reopened_at IS NOT NULL AND char_length(btrim(coalesce(reopen_reason, ''))) >= 3)
);
-- One live count per cash account and day; reopened counts stay as history.
CREATE UNIQUE INDEX cash_day_close_live ON cash_day_close (organization_id, account_id, close_date) WHERE status <> 'REOPENED';

CREATE FUNCTION cash_day_close_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE g text; grp boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT group_key, is_group INTO g, grp FROM account WHERE id = NEW.account_id AND organization_id = NEW.organization_id;
    IF g IS DISTINCT FROM 'cash' OR grp THEN
      RAISE EXCEPTION 'a day close counts a cash account' USING ERRCODE = '23514';
    END IF;
    IF NEW.status <> 'SUBMITTED' THEN
      RAISE EXCEPTION 'a new count starts as submitted' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  -- The count itself is frozen: only the review or the reopening is added, once, in this order.
  IF (NEW.organization_id, NEW.account_id, NEW.close_date, NEW.expected_amount, NEW.counted_amount, NEW.difference,
      NEW.ledger_fingerprint, NEW.explanation, NEW.notes, NEW.submitted_by_id, NEW.submitted_at)
     IS DISTINCT FROM
     (OLD.organization_id, OLD.account_id, OLD.close_date, OLD.expected_amount, OLD.counted_amount, OLD.difference,
      OLD.ledger_fingerprint, OLD.explanation, OLD.notes, OLD.submitted_by_id, OLD.submitted_at) THEN
    RAISE EXCEPTION 'a submitted cash count cannot be changed' USING ERRCODE = '42501';
  END IF;
  IF OLD.status = 'REOPENED' THEN
    RAISE EXCEPTION 'a reopened cash count is history and cannot be changed' USING ERRCODE = '42501';
  END IF;
  IF NEW.status = 'REVIEWED' AND OLD.status <> 'SUBMITTED' THEN
    RAISE EXCEPTION 'only a submitted count can be reviewed' USING ERRCODE = '42501';
  END IF;
  IF NEW.status = 'SUBMITTED' AND OLD.status <> 'SUBMITTED' THEN
    RAISE EXCEPTION 'a cash count cannot go back to submitted' USING ERRCODE = '42501';
  END IF;
  IF OLD.status = 'REVIEWED' AND (NEW.reviewed_by_id, NEW.reviewed_at, NEW.review_note) IS DISTINCT FROM (OLD.reviewed_by_id, OLD.reviewed_at, OLD.review_note) THEN
    RAISE EXCEPTION 'a review cannot be changed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER cash_day_close_guard BEFORE INSERT OR UPDATE ON cash_day_close FOR EACH ROW EXECUTE FUNCTION cash_day_close_guard();
CREATE TRIGGER cash_day_close_keep BEFORE DELETE ON cash_day_close FOR EACH ROW EXECUTE FUNCTION keep_master_record();

ALTER TABLE cash_day_close ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON cash_day_close FOR ALL USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());
REVOKE DELETE ON cash_day_close FROM siteledger_app;

-- ───────────── Permissions for existing system roles ─────────────
INSERT INTO role_permission (organization_id, role_id, permission)
SELECT r.organization_id, r.id, p.permission
FROM role r
JOIN (VALUES
  ('super_admin','rojmel.read'),('super_admin','cash.close'),('super_admin','cash.close.review'),
  ('owner','rojmel.read'),('owner','cash.close'),('owner','cash.close.review'),
  ('accountant','rojmel.read'),('accountant','cash.close'),('accountant','cash.close.review'),
  ('site_supervisor','rojmel.read'),('site_supervisor','cash.close')
) AS p(role_key, permission) ON p.role_key = r.key
WHERE r.is_system
ON CONFLICT DO NOTHING;

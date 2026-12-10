-- CreateEnum
CREATE TYPE "CostHeadKind" AS ENUM ('LABOUR', 'MATERIAL', 'SUBCONTRACT', 'MACHINERY', 'TRANSPORT', 'OTHER_DIRECT', 'OVERHEAD');

-- CreateEnum
CREATE TYPE "CategoryDirection" AS ENUM ('IN', 'OUT');

-- CreateEnum
CREATE TYPE "CategoryStatus" AS ENUM ('DRAFT', 'APPROVED');

-- CreateEnum
CREATE TYPE "PaymentMode" AS ENUM ('CASH', 'BANK', 'UPI', 'CHEQUE', 'OTHER');

-- CreateEnum
CREATE TYPE "BudgetStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "voucher" ADD COLUMN     "category_id" UUID,
ADD COLUMN     "party_id" UUID,
ADD COLUMN     "payment_mode" "PaymentMode",
ADD COLUMN     "repeat_of_id" UUID,
ADD COLUMN     "site_id" UUID;

-- CreateTable
CREATE TABLE "cost_head" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "name_gu" TEXT,
    "kind" "CostHeadKind" NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cost_head_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "entry_category" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "name_gu" TEXT,
    "name_key" TEXT NOT NULL,
    "direction" "CategoryDirection" NOT NULL,
    "account_id" UUID NOT NULL,
    "cost_head_id" UUID,
    "source_role" TEXT,
    "requires_site" BOOLEAN NOT NULL DEFAULT false,
    "restricted" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "status" "CategoryStatus" NOT NULL DEFAULT 'DRAFT',
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "created_by_id" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "entry_category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "site_budget_revision" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "revision_no" INTEGER NOT NULL,
    "effective_from" DATE NOT NULL,
    "reason" TEXT,
    "status" "BudgetStatus" NOT NULL DEFAULT 'DRAFT',
    "total_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "created_by_id" UUID NOT NULL,
    "submitted_by_id" UUID,
    "submitted_at" TIMESTAMPTZ(3),
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "decision_note" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "site_budget_revision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "site_budget_line" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "revision_id" UUID NOT NULL,
    "cost_head_id" UUID NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "note" TEXT,

    CONSTRAINT "site_budget_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cost_head_organization_id_code_key" ON "cost_head"("organization_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "cost_head_organization_id_id_key" ON "cost_head"("organization_id", "id");

-- CreateIndex
CREATE INDEX "entry_category_organization_id_direction_status_idx" ON "entry_category"("organization_id", "direction", "status");

-- CreateIndex
CREATE UNIQUE INDEX "entry_category_organization_id_direction_name_key_key" ON "entry_category"("organization_id", "direction", "name_key");

-- CreateIndex
CREATE UNIQUE INDEX "entry_category_organization_id_id_key" ON "entry_category"("organization_id", "id");

-- CreateIndex
CREATE INDEX "site_budget_revision_organization_id_site_id_status_idx" ON "site_budget_revision"("organization_id", "site_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "site_budget_revision_organization_id_site_id_revision_no_key" ON "site_budget_revision"("organization_id", "site_id", "revision_no");

-- CreateIndex
CREATE UNIQUE INDEX "site_budget_revision_organization_id_id_key" ON "site_budget_revision"("organization_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "site_budget_line_organization_id_revision_id_cost_head_id_key" ON "site_budget_line"("organization_id", "revision_id", "cost_head_id");

-- CreateIndex
CREATE INDEX "voucher_organization_id_site_id_voucher_date_idx" ON "voucher"("organization_id", "site_id", "voucher_date");

-- CreateIndex
CREATE INDEX "voucher_organization_id_category_id_idx" ON "voucher"("organization_id", "category_id");

-- AddForeignKey
ALTER TABLE "voucher" ADD CONSTRAINT "voucher_organization_id_category_id_fkey" FOREIGN KEY ("organization_id", "category_id") REFERENCES "entry_category"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voucher" ADD CONSTRAINT "voucher_organization_id_party_id_fkey" FOREIGN KEY ("organization_id", "party_id") REFERENCES "party"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voucher" ADD CONSTRAINT "voucher_organization_id_site_id_fkey" FOREIGN KEY ("organization_id", "site_id") REFERENCES "site"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voucher" ADD CONSTRAINT "voucher_organization_id_repeat_of_id_fkey" FOREIGN KEY ("organization_id", "repeat_of_id") REFERENCES "voucher"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cost_head" ADD CONSTRAINT "cost_head_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entry_category" ADD CONSTRAINT "entry_category_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entry_category" ADD CONSTRAINT "entry_category_organization_id_account_id_fkey" FOREIGN KEY ("organization_id", "account_id") REFERENCES "account"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entry_category" ADD CONSTRAINT "entry_category_organization_id_cost_head_id_fkey" FOREIGN KEY ("organization_id", "cost_head_id") REFERENCES "cost_head"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_budget_revision" ADD CONSTRAINT "site_budget_revision_organization_id_site_id_fkey" FOREIGN KEY ("organization_id", "site_id") REFERENCES "site"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_budget_line" ADD CONSTRAINT "site_budget_line_organization_id_revision_id_fkey" FOREIGN KEY ("organization_id", "revision_id") REFERENCES "site_budget_revision"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_budget_line" ADD CONSTRAINT "site_budget_line_organization_id_cost_head_id_fkey" FOREIGN KEY ("organization_id", "cost_head_id") REFERENCES "cost_head"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ───────────── Tenant isolation (RLS) ─────────────
ALTER TABLE cost_head ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON cost_head FOR ALL USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());
ALTER TABLE entry_category ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON entry_category FOR ALL USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());
ALTER TABLE site_budget_revision ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON site_budget_revision FOR ALL USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());
ALTER TABLE site_budget_line ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON site_budget_line FOR ALL USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

-- ───────────── Grants: master data and budget revisions are never deleted ─────────────
REVOKE TRUNCATE, DELETE ON TABLE cost_head, entry_category, site_budget_revision FROM siteledger_app;
REVOKE TRUNCATE ON TABLE site_budget_line FROM siteledger_app;
CREATE TRIGGER cost_head_guard BEFORE DELETE ON cost_head FOR EACH ROW EXECUTE FUNCTION keep_master_record();
CREATE TRIGGER entry_category_guard BEFORE DELETE ON entry_category FOR EACH ROW EXECUTE FUNCTION keep_master_record();
CREATE TRIGGER site_budget_revision_guard BEFORE DELETE ON site_budget_revision FOR EACH ROW EXECUTE FUNCTION keep_master_record();

-- ───────────── CHECK constraints ─────────────
ALTER TABLE site_budget_line ADD CONSTRAINT site_budget_line_amount CHECK (amount >= 0);
ALTER TABLE site_budget_revision ADD CONSTRAINT site_budget_revision_total CHECK (total_amount >= 0 AND revision_no >= 1);
-- Segregation of duties: whoever prepared a budget revision never approves it.
ALTER TABLE site_budget_revision ADD CONSTRAINT site_budget_revision_sod CHECK (status <> 'APPROVED' OR (decided_by_id IS NOT NULL AND decided_by_id <> created_by_id));
ALTER TABLE entry_category ADD CONSTRAINT entry_category_approved CHECK (status <> 'APPROVED' OR (approved_by_id IS NOT NULL AND approved_at IS NOT NULL));

-- ───────────── Category mapping protection (ADR-0034) ─────────────
-- An approved mapping never changes in place: changing the account, cost head or direction returns the category to DRAFT
-- (it must be approved again). Once an entry using the category is recorded, the mapping cannot change at all.
CREATE FUNCTION entry_category_mapping_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.account_id IS DISTINCT FROM OLD.account_id OR NEW.cost_head_id IS DISTINCT FROM OLD.cost_head_id OR NEW.direction IS DISTINCT FROM OLD.direction THEN
    IF EXISTS (SELECT 1 FROM voucher v WHERE v.organization_id = OLD.organization_id AND v.category_id = OLD.id AND v.status IN ('POSTED', 'REVERSED')) THEN
      RAISE EXCEPTION 'entry_category %: mapping is used by recorded entries and cannot change', OLD.id USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status = 'APPROVED' THEN
      RAISE EXCEPTION 'entry_category %: a changed mapping must be approved again', OLD.id USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER entry_category_mapping BEFORE UPDATE ON entry_category FOR EACH ROW EXECUTE FUNCTION entry_category_mapping_guard();

-- ───────────── Budget revision integrity ─────────────
-- Approved and rejected revisions are history: frozen. Lines change only while their revision is a DRAFT.
CREATE FUNCTION site_budget_revision_freeze() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status IN ('APPROVED', 'REJECTED') THEN
    RAISE EXCEPTION 'site_budget_revision %: decided revisions cannot change', OLD.id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER site_budget_revision_freeze BEFORE UPDATE ON site_budget_revision FOR EACH ROW EXECUTE FUNCTION site_budget_revision_freeze();

CREATE FUNCTION site_budget_line_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st "BudgetStatus";
BEGIN
  SELECT status INTO st FROM site_budget_revision WHERE organization_id = COALESCE(NEW.organization_id, OLD.organization_id) AND id = COALESCE(NEW.revision_id, OLD.revision_id);
  IF st IS DISTINCT FROM 'DRAFT' THEN
    RAISE EXCEPTION 'site_budget_line: lines change only while the revision is a draft' USING ERRCODE = 'check_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER site_budget_line_guard BEFORE INSERT OR UPDATE OR DELETE ON site_budget_line FOR EACH ROW EXECUTE FUNCTION site_budget_line_guard();

-- ───────────── Permissions for existing system roles ─────────────
INSERT INTO role_permission (organization_id, role_id, permission)
SELECT r.organization_id, r.id, p.permission
FROM role r
JOIN (VALUES
  ('super_admin','category.manage'),('super_admin','category.approve'),('super_admin','budget.read'),('super_admin','budget.manage'),('super_admin','budget.approve'),
  ('owner','category.manage'),('owner','category.approve'),('owner','budget.read'),('owner','budget.manage'),('owner','budget.approve'),
  ('accountant','category.manage'),('accountant','budget.read'),('accountant','budget.manage'),
  -- Supervisors prepare entries for their own sites (drafts; recording follows the approval policy and voucher.post).
  ('site_supervisor','voucher.read'),('site_supervisor','voucher.create')
) AS p(role_key, permission) ON p.role_key = r.key
WHERE r.is_system
ON CONFLICT DO NOTHING;

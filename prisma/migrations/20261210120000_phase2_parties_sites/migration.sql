-- Phase 2 (PR 1): parties and the full site record (ADR-0033/0034 context, phase-2-plan P2-M2/M3).

-- CreateEnum
CREATE TYPE "SiteProjectType" AS ENUM ('RESIDENTIAL', 'COMMERCIAL', 'INDUSTRIAL', 'INFRASTRUCTURE', 'RENOVATION', 'OTHER');

-- CreateEnum
CREATE TYPE "SiteContractType" AS ENUM ('LUMP_SUM', 'ITEM_RATE', 'LABOUR_ONLY', 'COST_PLUS', 'OTHER');

-- CreateEnum
CREATE TYPE "MilestoneStatus" AS ENUM ('PLANNED', 'IN_PROGRESS', 'DONE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ChangeOrderStatus" AS ENUM ('PROPOSED', 'APPROVED_BY_CLIENT', 'REJECTED');

-- CreateEnum
CREATE TYPE "PartyKind" AS ENUM ('CLIENT', 'SUPPLIER', 'CONTRACTOR', 'WORKER', 'EMPLOYEE', 'LENDER', 'OTHER');

-- AlterTable
ALTER TABLE "site" ADD COLUMN     "actual_end_date" DATE,
ADD COLUMN     "address_line" TEXT,
ADD COLUMN     "city" TEXT,
ADD COLUMN     "client_party_id" UUID,
ADD COLUMN     "contact_name" TEXT,
ADD COLUMN     "contact_phone" TEXT,
ADD COLUMN     "contract_amount" DECIMAL(18,2),
ADD COLUMN     "contract_date" DATE,
ADD COLUMN     "contract_type" "SiteContractType",
ADD COLUMN     "created_by_id" UUID,
ADD COLUMN     "district" TEXT,
ADD COLUMN     "expected_end_date" DATE,
ADD COLUMN     "latitude" DECIMAL(9,6),
ADD COLUMN     "longitude" DECIMAL(9,6),
ADD COLUMN     "name_gu" TEXT,
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "pincode" TEXT,
ADD COLUMN     "progress_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
ADD COLUMN     "project_type" "SiteProjectType",
ADD COLUMN     "retention_pct" DECIMAL(5,2),
ADD COLUMN     "start_date" DATE,
ADD COLUMN     "state" TEXT,
ADD COLUMN     "supervisor_membership_id" UUID,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "site_milestone" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "title_gu" TEXT,
    "planned_date" DATE,
    "done_date" DATE,
    "status" "MilestoneStatus" NOT NULL DEFAULT 'PLANNED',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "site_milestone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "site_progress" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "as_of" DATE NOT NULL,
    "progress_pct" DECIMAL(5,2) NOT NULL,
    "note" TEXT,
    "recorded_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "site_progress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "site_change_order" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "status" "ChangeOrderStatus" NOT NULL DEFAULT 'PROPOSED',
    "decided_on" DATE,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "site_change_order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "site_status_change" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "from_status" "SiteStatus",
    "to_status" "SiteStatus" NOT NULL,
    "reason" TEXT,
    "changed_by_id" UUID NOT NULL,
    "changed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "site_status_change_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "party" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "name_gu" TEXT,
    "name_key" TEXT NOT NULL,
    "kinds" "PartyKind"[],
    "contact_person" TEXT,
    "phone" TEXT,
    "alt_phone" TEXT,
    "email" TEXT,
    "address_line" TEXT,
    "city" TEXT,
    "state" TEXT,
    "pincode" TEXT,
    "gstin" TEXT,
    "pan_enc" TEXT,
    "pan_masked" TEXT,
    "bank_enc" TEXT,
    "bank_masked" TEXT,
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "party_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "site_milestone_organization_id_site_id_idx" ON "site_milestone"("organization_id", "site_id");

-- CreateIndex
CREATE INDEX "site_progress_organization_id_site_id_as_of_idx" ON "site_progress"("organization_id", "site_id", "as_of");

-- CreateIndex
CREATE UNIQUE INDEX "site_change_order_organization_id_site_id_number_key" ON "site_change_order"("organization_id", "site_id", "number");

-- CreateIndex
CREATE INDEX "site_status_change_organization_id_site_id_changed_at_idx" ON "site_status_change"("organization_id", "site_id", "changed_at");

-- CreateIndex
CREATE INDEX "party_organization_id_name_key_idx" ON "party"("organization_id", "name_key");

-- CreateIndex
CREATE UNIQUE INDEX "party_organization_id_code_key" ON "party"("organization_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "party_organization_id_id_key" ON "party"("organization_id", "id");

-- CreateIndex
CREATE INDEX "site_organization_id_status_idx" ON "site"("organization_id", "status");

-- AddForeignKey
ALTER TABLE "site" ADD CONSTRAINT "site_organization_id_client_party_id_fkey" FOREIGN KEY ("organization_id", "client_party_id") REFERENCES "party"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site" ADD CONSTRAINT "site_supervisor_membership_id_fkey" FOREIGN KEY ("supervisor_membership_id") REFERENCES "membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_milestone" ADD CONSTRAINT "site_milestone_organization_id_site_id_fkey" FOREIGN KEY ("organization_id", "site_id") REFERENCES "site"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_progress" ADD CONSTRAINT "site_progress_organization_id_site_id_fkey" FOREIGN KEY ("organization_id", "site_id") REFERENCES "site"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_change_order" ADD CONSTRAINT "site_change_order_organization_id_site_id_fkey" FOREIGN KEY ("organization_id", "site_id") REFERENCES "site"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_status_change" ADD CONSTRAINT "site_status_change_organization_id_site_id_fkey" FOREIGN KEY ("organization_id", "site_id") REFERENCES "site"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "party" ADD CONSTRAINT "party_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ═══════════════ Safeguards ═══════════════
ALTER TABLE party ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON party FOR ALL USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());
ALTER TABLE site_milestone ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON site_milestone FOR ALL USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());
ALTER TABLE site_progress ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON site_progress FOR ALL USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());
ALTER TABLE site_change_order ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON site_change_order FOR ALL USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());
ALTER TABLE site_status_change ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON site_status_change FOR ALL USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

-- History tables are append-only for the application; parties and sites are kept (made inactive / change status).
REVOKE TRUNCATE, UPDATE, DELETE ON TABLE site_progress, site_status_change FROM siteledger_app;
REVOKE TRUNCATE, DELETE ON TABLE party, site, site_milestone, site_change_order FROM siteledger_app;

CREATE FUNCTION keep_master_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% records are kept; change their status or mark them inactive instead', TG_TABLE_NAME USING ERRCODE = '42501';
END $$;
CREATE TRIGGER party_guard BEFORE DELETE ON party FOR EACH ROW EXECUTE FUNCTION keep_master_record();
CREATE TRIGGER site_guard BEFORE DELETE ON site FOR EACH ROW EXECUTE FUNCTION keep_master_record();
CREATE TRIGGER site_progress_guard BEFORE UPDATE OR DELETE ON site_progress FOR EACH ROW EXECUTE FUNCTION keep_master_record();
CREATE TRIGGER site_status_change_guard BEFORE UPDATE OR DELETE ON site_status_change FOR EACH ROW EXECUTE FUNCTION keep_master_record();

-- Financial closure (CLOSED) belongs to Phase 7 (site closure with a frozen report); Phase 2 cannot reach it.
CREATE FUNCTION site_status_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status::text = 'CLOSED' AND (TG_OP = 'INSERT' OR OLD.status::text <> 'CLOSED') THEN
    RAISE EXCEPTION 'site financial closure is not available yet' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER site_status_guard BEFORE INSERT OR UPDATE OF status ON site FOR EACH ROW EXECUTE FUNCTION site_status_guard();

ALTER TABLE site ADD CONSTRAINT site_amounts CHECK (
  (contract_amount IS NULL OR contract_amount >= 0) AND (retention_pct IS NULL OR (retention_pct >= 0 AND retention_pct <= 100))
  AND progress_pct >= 0 AND progress_pct <= 100);
ALTER TABLE site ADD CONSTRAINT site_dates CHECK (
  (start_date IS NULL OR expected_end_date IS NULL OR expected_end_date >= start_date)
  AND (start_date IS NULL OR actual_end_date IS NULL OR actual_end_date >= start_date));
ALTER TABLE site ADD CONSTRAINT site_geo CHECK (
  (latitude IS NULL OR (latitude BETWEEN -90 AND 90)) AND (longitude IS NULL OR (longitude BETWEEN -180 AND 180)));
ALTER TABLE site_progress ADD CONSTRAINT site_progress_range CHECK (progress_pct >= 0 AND progress_pct <= 100);
ALTER TABLE site_change_order ADD CONSTRAINT site_change_order_amount CHECK (amount <> 0);
ALTER TABLE party ADD CONSTRAINT party_has_kind CHECK (cardinality(kinds) >= 1);
CREATE UNIQUE INDEX party_gstin_unique ON party (organization_id, upper(gstin)) WHERE gstin IS NOT NULL;

-- Phase 2 permissions for the built-in roles of organizations that already exist (kept in step with system-roles.ts).
INSERT INTO role_permission (organization_id, role_id, permission)
SELECT r.organization_id, r.id, p.permission
FROM role r
JOIN (VALUES
  ('super_admin','site.read'),('super_admin','site.create'),('super_admin','site.manage'),('super_admin','site.progress'),
  ('super_admin','party.read'),('super_admin','party.manage'),
  ('owner','site.read'),('owner','site.create'),('owner','site.manage'),('owner','site.progress'),('owner','party.read'),('owner','party.manage'),
  ('accountant','site.read'),('accountant','party.read'),('accountant','party.manage'),
  ('site_supervisor','site.read'),('site_supervisor','site.progress'),('site_supervisor','party.read'),
  ('data_entry','site.read'),('data_entry','party.read'),('data_entry','party.manage'),
  ('read_only','site.read'),('read_only','party.read')
) AS p(role_key, permission) ON p.role_key = r.key
WHERE r.is_system
ON CONFLICT DO NOTHING;

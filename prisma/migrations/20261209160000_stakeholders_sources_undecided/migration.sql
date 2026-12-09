-- CreateEnum
CREATE TYPE "StakeholderRecordStatus" AS ENUM ('DRAFT', 'CONFIRMED');

-- CreateEnum
CREATE TYPE "AuthorityLevel" AS ENUM ('NONE', 'JOINT', 'SOLE');

-- CreateEnum
CREATE TYPE "SourceKind" AS ENUM ('EXCEL', 'CSV', 'GOOGLE_SHEETS_EXPORT', 'TALLY_EXPORT', 'OTHER_SOFTWARE_EXPORT', 'HANDWRITTEN_TRANSCRIBED', 'WHATSAPP', 'BANK_STATEMENT', 'RECEIPTS_INVOICES', 'MANUAL_ENTRY');

-- CreateEnum
CREATE TYPE "ExtractionMethod" AS ENUM ('FILE_PARSE', 'MANUAL_ENTRY', 'HUMAN_TRANSCRIPTION', 'AI_EXTRACTED');

-- AlterEnum
ALTER TYPE "ImportStatus" ADD VALUE 'ARCHIVED';

-- AlterEnum
ALTER TYPE "LegalStructure" ADD VALUE 'UNDECIDED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "OwnerRole" ADD VALUE 'TO_BE_CONFIRMED';
ALTER TYPE "OwnerRole" ADD VALUE 'OTHER';

-- AlterTable
ALTER TABLE "business_owner" DROP COLUMN "membership_id",
ADD COLUMN     "address" TEXT,
ADD COLUMN     "agreed_capital" DECIMAL(18,2),
ADD COLUMN     "effective_from" DATE,
ADD COLUMN     "effective_to" DATE,
ADD COLUMN     "email" TEXT,
ADD COLUMN     "financial_authority" "AuthorityLevel" NOT NULL DEFAULT 'NONE',
ADD COLUMN     "linked_user_id" UUID,
ADD COLUMN     "loss_share_pct" DECIMAL(7,4),
ADD COLUMN     "management_authority" "AuthorityLevel" NOT NULL DEFAULT 'NONE',
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "ownership_pct" DECIMAL(7,4),
ADD COLUMN     "phone" TEXT,
ADD COLUMN     "record_status" "StakeholderRecordStatus" NOT NULL DEFAULT 'DRAFT';

-- AlterTable
ALTER TABLE "import_batch" ADD COLUMN     "archive_reason" TEXT,
ADD COLUMN     "extraction" "ExtractionMethod" NOT NULL DEFAULT 'FILE_PARSE',
ADD COLUMN     "reviewed_at" TIMESTAMPTZ(3),
ADD COLUMN     "reviewed_by_id" UUID,
ADD COLUMN     "source_id" UUID;

-- AlterTable
ALTER TABLE "import_row" ADD COLUMN     "source_ref" TEXT,
ADD COLUMN     "warnings" JSONB;

-- CreateTable
CREATE TABLE "import_source" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "kind" "SourceKind" NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "covers_from" DATE,
    "covers_to" DATE,
    "custodian" TEXT,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "import_source_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "import_source_organization_id_idx" ON "import_source"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "import_source_organization_id_id_key" ON "import_source"("organization_id", "id");

-- AddForeignKey
ALTER TABLE "business_owner" ADD CONSTRAINT "business_owner_organization_id_linked_user_id_fkey" FOREIGN KEY ("organization_id", "linked_user_id") REFERENCES "membership"("organization_id", "user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_source" ADD CONSTRAINT "import_source_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_batch" ADD CONSTRAINT "import_batch_organization_id_source_id_fkey" FOREIGN KEY ("organization_id", "source_id") REFERENCES "import_source"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ═══════════════ Safeguards: stakeholders, sources, provenance ═══════════════
-- New enum values are compared as text so they can be used in the same migration.
ALTER TABLE import_source ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON import_source FOR ALL USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());
REVOKE TRUNCATE, DELETE ON TABLE import_source FROM siteledger_app;
ALTER TABLE import_source ADD CONSTRAINT import_source_dates CHECK (covers_from IS NULL OR covers_to IS NULL OR covers_to >= covers_from);

ALTER TABLE business_owner ADD CONSTRAINT business_owner_pct_ranges CHECK (
  (ownership_pct IS NULL OR (ownership_pct >= 0 AND ownership_pct <= 100)) AND
  (loss_share_pct IS NULL OR (loss_share_pct >= 0 AND loss_share_pct <= 100)));
ALTER TABLE business_owner ADD CONSTRAINT business_owner_agreed_capital CHECK (agreed_capital IS NULL OR agreed_capital >= 0);
ALTER TABLE business_owner ADD CONSTRAINT business_owner_dates CHECK (effective_from IS NULL OR effective_to IS NULL OR effective_to >= effective_from);
-- A role that is not confirmed cannot be a confirmed record.
ALTER TABLE business_owner ADD CONSTRAINT business_owner_confirmed_role CHECK (record_status <> 'CONFIRMED' OR role::text <> 'TO_BE_CONFIRMED');

CREATE FUNCTION business_owner_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'stakeholder records are kept; mark them inactive instead' USING ERRCODE = '42501';
END $$;
CREATE TRIGGER business_owner_guard BEFORE DELETE ON business_owner FOR EACH ROW EXECUTE FUNCTION business_owner_guard();

-- Extracted or transcribed rows need a recorded human review before the batch can be approved or committed.
ALTER TABLE import_batch ADD CONSTRAINT import_batch_review_before_approval CHECK (
  status::text NOT IN ('APPROVED','COMMITTED') OR extraction::text NOT IN ('AI_EXTRACTED','HUMAN_TRANSCRIPTION') OR reviewed_at IS NOT NULL);

-- Archived batches are frozen like committed and cancelled ones.
CREATE OR REPLACE FUNCTION import_batch_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'import batches are kept; cancel instead' USING ERRCODE = '42501'; END IF;
  IF OLD.status::text IN ('COMMITTED','CANCELLED','ARCHIVED') THEN
    RAISE EXCEPTION 'committed, cancelled or archived import batches cannot be changed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

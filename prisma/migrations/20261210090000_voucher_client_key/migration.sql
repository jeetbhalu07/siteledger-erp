
-- AlterTable
ALTER TABLE "voucher" ADD COLUMN     "client_key" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "voucher_organization_id_client_key_key" ON "voucher"("organization_id", "client_key");


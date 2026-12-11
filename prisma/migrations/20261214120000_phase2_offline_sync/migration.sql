-- Phase 2 Package 5 (ADR-0041): offline entry sync.
-- Hand-written: Prisma's diff also proposes dropping "guard_tx" (the N9 guard table, created in raw SQL and not in
-- the Prisma schema). That must never happen; this migration only adds columns and an index.

-- An upload id chosen by the browser, so a repeated upload of the same photo returns the same attachment.
ALTER TABLE "attachment" ADD COLUMN "client_key" UUID;
CREATE UNIQUE INDEX "attachment_organization_id_client_key_key" ON "attachment"("organization_id", "client_key");

-- Fingerprint of the first submission under a voucher client key; a repeat with different contents is refused.
ALTER TABLE "voucher" ADD COLUMN "client_fingerprint" TEXT;

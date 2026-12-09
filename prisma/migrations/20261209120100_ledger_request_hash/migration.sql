-- Idempotency hardening: a replay with the same key but different content must be detectable.
-- journal_entry is empty when this runs (added in the same release as the ledger core).
ALTER TABLE "journal_entry" ADD COLUMN "request_hash" TEXT NOT NULL;
ALTER TABLE "journal_entry" ADD CONSTRAINT journal_entry_request_hash_format CHECK (request_hash ~ '^[0-9a-f]{64}$');

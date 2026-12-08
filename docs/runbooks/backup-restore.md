# Runbook — Backup & Restore

Status: **procedure defined; scripts are built in Phase 0 (task 0.14) and production setup in Phase 8.** Update this file whenever the scripts change.

## 1. What is backed up
| Asset | Method | Schedule | Retention | Encryption |
|------|--------|----------|-----------|-----------|
| PostgreSQL (all data) | `pg_dump -Fc` logical dump (dev/staging); wal-g base backup + continuous WAL (production) | daily 02:00 IST; WAL continuous | 30 daily · 12 monthly · 9 yearly | `age` public-key encryption before upload |
| Uploaded files (S3/MinIO bucket) | bucket versioning + `rclone sync` to an off-site provider | hourly | 90 days of versions | provider SSE + the bucket is private |
| Configuration (`.env`, compose files, Nginx, age **private** key) | Manual encrypted copy in the owner's password manager / sealed offline media | on every change | — | password manager |

The age **private key never lives on the server.** The server holds only the public key, so a compromised server cannot read old backups.

## 2. Verify backups (automated)
- Each run writes a `BackupRun` row (status, size, sha256, location). Failures alert the admin (dashboard banner + monitoring).
- **Weekly restore test** (staging/CI job): download the latest backup → decrypt → restore into an ephemeral Postgres → run `npm run verify:ledger` (trial balance, control accounts, audit hash chain, closure bridge) → record `RESTORE_TEST` in `BackupRun`.

## 3. Restore procedures

### 3a. Full restore to a new server (disaster)
1. Provision a server (doc 14 §1); install Docker; clone the repo at the production tag.
2. Restore `.env` and the compose files from the password manager.
3. `docker compose -f docker/compose.prod.yml up -d postgres minio`
4. Fetch the latest backup: `scripts/backup-fetch.sh --latest` (needs off-site credentials).
5. Decrypt: `age -d -i <private-key-file> backup.dump.age > backup.dump` (the private key is brought on removable media and removed afterwards).
6. Restore: `scripts/restore.sh backup.dump` (creates the DB, runs `pg_restore --no-owner --role=app`, re-applies grants).
   - PITR (production): `wal-g backup-fetch` + `recovery_target_time = '<YYYY-MM-DD HH:MM:SS+05:30>'`.
7. Restore files: `rclone sync offsite:bucket minio:bucket`.
8. `docker compose run --rm migrate` (no-op if already at the latest migration).
9. `npm run verify:ledger` must pass; then `docker compose up -d app worker nginx`.
10. Log in as Super Admin; check the dashboard totals against the last known report; record the incident in `docs/incidents/`.
Target: ≤ 2 hours.

### 3b. Recover a single mistaken change
Do **not** restore the database. Posted financial data is corrected by reversal in the app (audited). For master-data mistakes, restore the backup into a separate scratch DB, read the old values, and re-enter them through the app.

## 4. Responsibilities
| Task | Who |
|-----|-----|
| Monitor backup alerts | Super Admin |
| Hold the age private key + off-site credentials | Owner (and one trusted deputy) |
| Quarterly manual restore drill | Super Admin + developer |

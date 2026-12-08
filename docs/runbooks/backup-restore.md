# Runbook — Backup & Restore

Status (2026-12-08): **scripts implemented and drilled in development** (Phase 0, task 0.14).
Production scheduling, off-site copies and WAL/PITR depend on hosting (decision C-7) and are planned for Phase 8.
Update this file whenever the scripts change.

## 1. What is backed up

| Asset | Method (implemented) | Encryption | Planned for production |
|---|---|---|---|
| PostgreSQL (all data) | `scripts/backup.sh`: `pg_dump --format=custom` streamed into `age` → `siteledger-<UTC>.dump.age` | `age` public key (recipients file) | daily schedule, off-site copy; wal-g + continuous WAL for PITR |
| Uploaded files (local driver) | same script: `tar` of the storage directory streamed into `age` → `siteledger-<UTC>.files.tar.age` (files are already AES-256-GCM encrypted by the app) | `age` | S3 driver: bucket versioning + replication |
| Integrity | `siteledger-<UTC>.sha256` (SHA-256 of both archives) | — | — |
| Configuration (`.env`, compose env, Nginx, **age private key**) | manual encrypted copy in the owner's password manager / offline media | password manager | — |

- No plaintext dump is ever written to disk. Output files are created with `umask 077`.
- Retention: `scripts/backup.sh --keep-days N` (default 30) deletes older local backups.
- Each run records an `ops_run` row (`BACKUP`, status, size, sha256); System status shows recent runs.
- **The age private key never lives on the server.** The server holds only the recipients (public) file.
  Development uses a throwaway key pair in `.secrets/` (git-ignored), created by `scripts/setup-dev.sh`.

## 2. Commands

```bash
npm run backup                                    # scripts/backup.sh  → ./backups (BACKUP_DIR)
npm run backup:verify -- --identity <private-key> # restore test: latest backup → scratch DB → verify → drop
npm run verify:db                                 # structural checks of the live database
scripts/restore.sh <x.dump.age> --identity <key> --target siteledger_<new> [--files <x.files.tar.age> --storage-dir <empty dir>]
```

Safety rules built into the scripts (see `docs/runbooks/infrastructure-isolation.md`):
- All scripts refuse databases not named `siteledger` / `siteledger_*`.
- `restore.sh` only restores into a **new** database named `siteledger_<suffix>` and an empty storage directory; it verifies the checksum first and re-applies `timezone = UTC` and schema grants.
- `verify-restore.sh` uses the fixed scratch database `siteledger_restore_check`, which it drops afterwards.

`verify-db` checks: all migrations applied · RLS enabled on all 10 tenant tables · app role cannot alter schema or audit log nor bypass RLS · `TimeZone = UTC` · every audit hash chain intact · (with `--storage`) every stored file decrypts and matches its checksum. Phase 1 adds the ledger invariants (`verify:ledger`).

## 3. Verified drills

| Date | Drill | Result |
|---|---|---|
| 2026-12-08 | Test DB: E2E run → backup (DB + files) → `DROP DATABASE siteledger_test` + delete storage → restore with files → `verify-db --storage` → E2E sign-in, admin and read-only journeys against the restored DB | **Pass** (2 orgs, 7 users, 1 attachment, 3 audit chains / 13 records intact, file decrypts) |
| 2026-12-08 | Dev DB: `npm run backup` → `npm run backup:verify` | **Pass** (migrations 4/4, RLS, grants, UTC, 2 chains / 6 records) |
| 2026-12-08 | Production containers: Postgres volume backup | **Not yet drilled** — needs the backup job inside the compose network (Phase 8) |

## 4. Restore procedures

### 4a. Full restore to a new server (disaster)
1. Provision the server (doc 14), install Docker, clone the repository at the production tag.
2. Restore `docker/.env.production` and TLS certificates from the password manager / certbot.
3. `docker compose -f docker/compose.prod.yml --env-file docker/.env.production up -d db` (empty volume → roles and database are created).
4. Bring the backup files and the age **private key** on removable media.
5. Restore into a new database, e.g. `siteledger_restored`, with `scripts/restore.sh … --target siteledger_restored --files … --storage-dir <volume path>` run from a container on the internal network (owner URL pointing at `db`).
6. Run `verify-db` against it; then switch `DATABASE_URL`/`MIGRATION_DATABASE_URL` to the restored database (or rename databases while the app is stopped).
7. `up -d` (migrator runs; no-op when current), sign in as Super Admin, compare the dashboard with the last known state, record the incident in `docs/incidents/`.
8. Remove the private key from the server.
Target: ≤ 2 hours.

### 4b. Recover a single mistaken change
Do **not** restore over the live database. Posted financial data (Phase 1+) is corrected by reversal in the app.
For master data, restore a backup into a scratch `siteledger_<suffix>` database, read the old values, re-enter them in the app, drop the scratch database.

## 5. Responsibilities
| Task | Who |
|---|---|
| Watch backup status (System status page) | Super Admin |
| Hold the age private key + off-site credentials | Owner (and one trusted deputy) |
| Quarterly restore drill (`backup:verify` + manual sign-in) | Super Admin + developer |

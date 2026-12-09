# ADR-0025: Backups encrypted with age public keys

- **Status:** Accepted
- **Date:** 2026-12-08

## Context
Backups contain all business data. The server should not hold the key that decrypts them.

## Decision
- `pg_dump -Fc` and the file store are streamed into `age -R <recipients>` (no plaintext on disk) with SHA-256 manifests; retention by age in days.
- The private key is kept off the server (owner custody, C-7); restores need it explicitly (`--identity`).
- `restore.sh` restores only into a new database; `verify-restore.sh` restores the latest backup into a scratch database, verifies structure and audit chains, records the result and drops the scratch database.

## Consequences
- Restore drill passed on 2026-12-08 (database + files, then E2E against the restored database).
- Off-site copy and schedule depend on hosting (C-7).

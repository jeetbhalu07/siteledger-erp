# Incident 2026-12-08 — SiteLedger image build filled the Furniture ERP Docker VM

| | |
|---|---|
| Status | **Open — data integrity of the Furniture ERP local database is unconfirmed** |
| Affected | Colima profile `furniture-erp` (Docker context `colima-furniture-erp`), container `supabase_db_furniture-business-erp`, volume `supabase_db_furniture-business-erp`, image `public.ecr.aws/supabase/postgres:17.12.0.006` |
| Not affected | SiteLedger development and test databases (native PostgreSQL on the Mac, outside Docker) |
| Caused by | SiteLedger Phase 0 work (Claude), building the production image in the only Docker context on the machine |

## Timeline (IST)

| Time | Event |
|---|---|
| ~12:55 | `docker build` of the SiteLedger image started in the active Docker context, which was `colima-furniture-erp` (the only Colima profile). The legacy builder built every stage, ~6 GB of layers. |
| ~12:59 | The Mac's data volume filled (ENOSPC). The VM's sparse disk images could not grow; the guest kernel logged write I/O errors on `vda1` (VM root) and `vdb1` (Docker data disk, holds the Supabase volume), and `vdb1` aborted its ext4 journal. The Supabase container turned `unhealthy`; Postgres reported `could not open file "global/pg_filenode.map": Input/output error`. |
| ~13:12 | The owner freed space on the Mac (16 GB free). The VM still returned I/O errors. |
| 13:15 | Logical backup attempts failed: `pg_dumpall` inside the container could not start (image files unreadable); `pg_dump` from the Mac via port 54322 failed with the I/O error above. No logical dump of the Furniture ERP database exists. |
| 13:16 | VM stopped cleanly (`colima stop furniture-erp`). **Raw data disk cloned** (APFS copy-on-write) to `~/Backups/colima-furniture-erp-datadisk-before-repair-20261208-1316` (8 GiB sparse image, mode 600). |
| 13:17 | VM started. Kernel: `recovery complete` for the `vdb1` journal, `mounting fs with errors, running e2fsck is recommended`. |
| 13:17 | Docker/containerd stopped inside the VM, all `vdb1` mounts unmounted, `e2fsck -f -y /dev/vdb1` run: passes 1–5 completed, no repairs reported, exit 0. |
| 13:18 | VM restarted. Supabase Postgres: `database system was not properly shut down; automatic recovery in progress` → `ready to accept connections`; container `healthy`. |
| 13:18 | Read-only check from the Mac: `public` schema has **0 tables**; database `postgres` size **8270 kB**. Whether this matches the state before the incident is **unknown**. |
| 13:19–13:51 | Removed only SiteLedger-created objects from the VM (intermediate build images, a stopped build container, `node:22-alpine`, `postgres:16-alpine`, `nginx:1.27-alpine`, the `siteledger-smoke` stack and its volumes, BuildKit cache). |

## Current state

- Container `supabase_db_furniture-business-erp` running and `healthy`; volume and image present.
- `docker system df` fails: `lstat .../snapshots/59/fs: no such file or directory`. The missing snapshot belongs to the Supabase image `public.ecr.aws/supabase/postgres:17.12.0.006` (its blob was one of those that returned I/O errors). The running container does not depend on it, but **recreating the container from this image may fail or behave incorrectly**.
- Health of Postgres does **not** prove the data is complete. Crash recovery replays WAL only for writes that reached disk; writes that failed with I/O errors before the journal abort may be lost.

## Unresolved concerns

1. Is 0 tables in `public` the expected state, or was data lost? (Supabase projects often keep data in `public`; an empty `public` with an 8 MB database suggests either a fresh project or loss.)
2. Integrity of other schemas (`auth`, `storage`, app schemas) and of the Supabase migrations history is unchecked.
3. The Supabase image has a missing layer snapshot.

## Rules in force (owner instruction, 2026-12-08)

- The pre-repair disk clone must not be deleted.
- The Furniture ERP database, container, image and volume must not be deleted, reset, recreated or modified. No `supabase db reset` or similar.
- No further filesystem repairs without explicit approval.
- Furniture ERP recovery is handled separately from SiteLedger work.

## Proposed read-only diagnostic plan (awaiting approval — not executed)

All steps are read-only; none writes to the live database, the volume, the image or the disk clone.

1. **Compare with the project's expectations (no Docker access):** in the Furniture ERP repository, list `supabase/migrations/*` and `supabase/seed.sql` to learn which tables should exist in `public`.
2. **Inspect the live database, read-only session:** connect with `psql` to `127.0.0.1:54322` using `default_transaction_read_only=on` and run catalogue queries only — schemas and table counts per schema (`pg_namespace`, `pg_class`), `supabase_migrations.schema_migrations` contents, row counts of `auth.users` and `storage.objects`, `pg_stat_database` (`xact_commit`, `stats_reset`) and `pg_control_checkpoint()` to see recovery history.
3. **Check the Postgres server log** (`docker logs supabase_db_furniture-business-erp`) for errors before 12:55 and during recovery.
4. **Inspect the pre-repair clone offline, without touching the original:** make a second APFS clone of the backup, attach that clone read-only to a temporary, separate Lima VM (not the `furniture-erp` profile), mount `vdb1` with `-o ro,noload`, and list the Postgres data directory of the volume (`PG_VERSION`, `base/*` sizes) to compare with the live volume. The original backup file is never mounted.
5. Report findings and options (keep as is / restore from clone / rebuild from migrations) for the owner to decide.

## Prevention (implemented in SiteLedger)

See `docs/runbooks/infrastructure-isolation.md` and the "Infrastructure isolation" section of `CLAUDE.md`:
SiteLedger image builds refuse any Docker context other than a dedicated `siteledger*` one (or CI), check free disk first, use BuildKit; scripts refuse non-SiteLedger databases.

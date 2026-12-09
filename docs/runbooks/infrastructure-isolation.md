# Infrastructure isolation (local development and builds)

Why: on 2026-12-08 a SiteLedger image build ran in another project's Docker VM and filled it
(`docs/incidents/2026-12-08-furniture-erp-docker-vm.md`). These rules keep SiteLedger from touching any
other project's databases, containers, volumes or Docker contexts.

## Rules

| # | Rule | Enforced by |
|---|---|---|
| 1 | Local development and tests use **native PostgreSQL 16** (Homebrew), not Docker. | `scripts/setup-dev.sh`; no dev compose file exists |
| 2 | SiteLedger databases are named `siteledger` (dev), `siteledger_test` (tests), `siteledger_restore_check` (restore test, scratch) or `siteledger_<suffix>` (restores). Nothing else. | `src/config/database-guard.ts` (app env validation, `prisma.config.ts`, `scripts/verify-db.ts`); `assert_siteledger_db` in `scripts/lib-env.sh` (backup, restore, verify-restore, reset-test-db) |
| 3 | Dedicated roles: `siteledger_owner` (schema owner: migrations, backups) and `siteledger_app` (runtime, RLS-bound). | `scripts/db/bootstrap-roles.sql` |
| 4 | Dev and test databases are separate. Test tooling refuses any database other than `siteledger_test` on a local host. | `tests/support/load-test-env.ts`; `reset-test-db.sh` (`assert_siteledger_db … siteledger_test`, `assert_local_db`) |
| 5 | Destructive database operations need the database name typed back (interactive) or `SITELEDGER_CONFIRM=<db name>` (automation). | `confirm_destructive` in `scripts/lib-env.sh` (used by `reset-test-db.sh`; test global setups pass `SITELEDGER_CONFIRM=siteledger_test`) |
| 6 | Restores never overwrite: the target must be a **new** `siteledger_<suffix>` database and an empty storage directory. | `scripts/restore.sh` |
| 7 | Compose project name `siteledger`; volumes and networks are created under it (`siteledger_db-data`, `siteledger_internal`, …). Temporary stacks use their own name (e.g. `-p siteledger-smoke`) and are removed with `down -v`. | `docker/compose.prod.yml` (`name: siteledger`) |
| 8 | **Never build or run SiteLedger containers in another project's Docker context** (e.g. `colima-furniture-erp`). Local image builds only in a dedicated context whose name starts with `siteledger`, with ≥ 20 GB free on the Mac. Otherwise images are built by CI. | `scripts/docker-build.sh` refuses other contexts and low disk |
| 9 | Builds use BuildKit (only the stages a target needs; far less disk than the legacy builder). | `scripts/docker-build.sh`, CI |
| 10 | Never change the user's global Docker configuration or default context for SiteLedger work. Select the SiteLedger context per command (`DOCKER_CONTEXT=…`). | convention (CLAUDE.md) |

## Creating a dedicated local build environment (optional)

Only if local image builds are needed (CI builds them otherwise). Needs ~3 GB RAM while running and up
to 20 GB disk:

```bash
colima start siteledger --cpu 2 --memory 3 --disk 20      # separate VM, separate disk
DOCKER_CONTEXT=colima-siteledger scripts/docker-build.sh app worker
colima stop siteledger                                     # free the RAM afterwards
```

## Machine constraints (owner's MacBook Pro M2, 8 GB RAM)

- Keep Docker VMs stopped when not needed; native Postgres + `next dev` use ~1 GB.
- `next build` peaks at ~850 MB RSS; Playwright uses the installed Chrome (no browser downloads).
- Check `df -h /System/Volumes/Data` before any image build: VM disks grow on the Mac's disk.

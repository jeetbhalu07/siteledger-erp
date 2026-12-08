# ADR-0022: Native PostgreSQL for development; strict infrastructure isolation

- **Status:** Accepted
- **Date:** 2026-12-08

## Context
The owner's machine has 8 GB RAM and hosts other projects. On 2026-12-08 a SiteLedger image build ran in the Furniture ERP Docker VM and filled it (`docs/incidents/2026-12-08-furniture-erp-docker-vm.md`).

## Decision
- Development and tests use native PostgreSQL 16 (Homebrew); no dev Docker services (replaces roadmap task 0.4's compose.dev.yml).
- Only `siteledger` / `siteledger_*` databases may be used, enforced in the app, Prisma config and scripts; test tooling only `siteledger_test` on localhost.
- Destructive database operations require typed confirmation or `SITELEDGER_CONFIRM=<db>`.
- Local image builds only in a dedicated `siteledger*` Docker context with ≥ 20 GB free (`scripts/docker-build.sh`); otherwise CI builds images.

## Consequences
- Rules in `docs/runbooks/infrastructure-isolation.md` and CLAUDE.md. Tested by `tests/unit/isolation.test.ts`.

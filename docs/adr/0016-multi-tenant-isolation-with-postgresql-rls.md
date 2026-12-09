# ADR-0016: Organization isolation with PostgreSQL row-level security

- **Status:** Accepted
- **Date:** 2026-12-08

## Context
SiteLedger is SaaS-ready: several organizations may share one database. A missed `where organizationId` in application code must not leak data.

## Decision
- Every tenant table carries `organization_id` and has an RLS policy keyed on `current_setting('app.org_id')` (and `app.user_id` for membership lookups).
- The app connects as `siteledger_app` (DML only, `NOBYPASSRLS`); migrations, seed and backups use `siteledger_owner`.
- `withTenantTx` / `tenantDb` set the context with `set_config(..., true)` per transaction; without a context, tenant tables return no rows.
- Services still filter by organization (defence in depth); cross-org ids look like missing records (404).

## Consequences
- Tested: `tests/integration/isolation.test.ts`, authz matrix cross-org cases, `verify-db` RLS check.
- Every new tenant table needs an RLS policy in its migration and must be added to `verify-db`'s table list.
- Platform tables (user, session, login challenge, rate limit, ops run) are not tenant-scoped and are only reached through dedicated services.

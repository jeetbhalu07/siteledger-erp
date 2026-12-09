# ADR-0026: Dependency advisories: gate with a dated allowlist

- **Status:** Accepted
- **Date:** 2026-12-08

## Context
`npm audit` reports a high-severity ReDoS in `effect` reachable only through the Prisma CLI. The only offered fix downgrades Prisma to v6.

## Decision
- `npm run audit:check` fails on any high/critical advisory in production dependencies unless listed in `security/audit-allowlist.json` with a reason, review date and **expiry date**.
- GHSA-7589-6fvf-x4pw accepted until 2027-03-31.

## Consequences
- CI stays strict for new advisories; accepted ones are re-reviewed when they expire.

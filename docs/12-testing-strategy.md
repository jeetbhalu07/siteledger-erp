# 12 — Testing Strategy

## 1. Pyramid
| Layer | Tool | Scope | Target |
|------|------|-------|--------|
| Unit | Vitest | decimal utils, wage calc, GST split, WAC costing, allocation math, formatters, Zod schemas | ≥ 90% lines in `lib/` and calc modules |
| Service integration | Vitest + Testcontainers (real PostgreSQL 16) | each service with real DB, transactions, triggers | every posting rule in doc 08 has a test |
| Authorization | Vitest integration | matrix tests: each role × each action × own/other site | 100% of actions covered |
| E2E | Playwright | critical journeys J1–J12 on desktop + mobile viewport, en + gu | smoke suite on every PR, full nightly |
| Accessibility | axe-core via Playwright | key pages, both themes | zero serious/critical violations |
| Performance | k6 or autocannon + seeded 5-yr dataset | dashboard, ledger, reports | p95 targets from PRD |

## 2. Accounting invariant tests (run after every integration test and nightly on staging data)
1. Trial balance: Σ debit = Σ credit (overall, per entry).
2. Σ site net profit (after allocation) + unallocated overhead = business net profit.
3. Cash book closing(D) = opening(D) + receipts − payments; equals opening(D+1).
4. Inventory ledger value (1400) = Σ StockBalance.value.
5. AR control (1300) = Σ party sub-ledger balances; same for AP, wages payable, advances.
6. Balance sheet balances; cash-flow net change = Δ(cash + bank).
7. Owner transactions produce zero change in income-statement accounts except `OWNER_PAID_EXPENSE` and `OWNER_PAID_PURCHASE` (cost once).
8. No journal lines exist for a CLOSED site after `closedAt` (except closure adjustments).

### 2a. Financial reconciliation suite (v2 — runs in CI on every PR)
9. Owner: for every owner, Σ owner transactions by kind = movement in OWNER_CAPITAL/CURRENT/DRAWINGS/LOAN; "payable to owner" = current + loan balances.
10. Owner-paid expense: business P&L cost increases exactly once; personal-book mirror amount = business-book credit to owner.
11. Personal-book isolation: business reports with any filter combination return zero personal-book lines.
12. Legal-structure matrix: each owner intent × {proprietorship, partnership(fixed), partnership(fluctuating), LLP, Pvt Ltd} posts to the expected roles; FY close appropriation per structure.
13. GST matrix: {none, regular, composition} × {intra, inter-state} — creditable vs cost-added GST.
14. Wage engine matrix: wage type × rule set (half-day, OT modes, holiday paid/unpaid/worked, weekly off, monthly basis) — table-driven expected values reviewed by owner.
15. Closure bridge: profit → cash bridge equals independently computed cash surplus for the golden site.
16. Metric registry parity: dashboard, site 360, report and closure values for the same filter are identical (snapshot across surfaces).
17. Backup/restore: nightly restore of latest backup into an ephemeral DB, then run invariants 1–16; result recorded in `BackupRun`.

### 2b. UX tests
- Simple-mode vocabulary scan (en/gu).
- Playwright timing of quick "Money out" with scripted input on a throttled mobile profile (functional budget ≤ 5 s machine time; the 10–15 s human target is validated in moderated tests).
- Offline: entry made offline syncs exactly once after reconnect (idempotency).

## 3. Property-based tests (fast-check)
- Random sequences of purchases/issues/transfers never produce negative stock (when disallowed) and WAC value is conserved across transfers.
- Random wage/advance/payment sequences: worker balance = accrued − paid − recovered.
- Random Rojmel postings keep trial balance balanced.

## 4. Golden scenario tests
A scripted "life of a site" fixture (contract → advances → purchases → attendance → wages → RA bills → receipts → owner-paid expenses → transfers → closure) with hand-calculated expected closure report in a YAML file reviewed by the owner/CA. Any change in result fails CI.

## 5. Test data
- `prisma/seed.ts`: CoA, roles, cost heads, categories (en/gu), demo company (dev only).
- Factories (`tests/factories`) per model.
- Each integration test runs in a transaction rolled back, or a fresh schema per worker.

### Shared test database: one suite at a time (2026-12-10)
Local development and CI use one test database, `siteledger_test`, rebuilt from migrations at the start of the integration suite and of the E2E suite.
Running two suites at once corrupts both: one drops the tables the other is using. This happened once in Phase 2 PR 2, when an integration run started during an E2E run.
- **Safeguard:** each suite's global setup takes a PostgreSQL session-level advisory lock (`pg_try_advisory_lock(hashtextextended('siteledger-test-suite', 0))`) on `siteledger_test`. It holds the lock until the suite ends; Vitest and Playwright global teardown release it (`tests/support/test-db-lock.ts`).
- A second suite fails immediately, naming the holder (`application_name` `siteledger-test-lock:<suite>:<pid>`). It does not touch the database.
- `scripts/db/reset-test-db.sh` **holds** the same lock for its whole destructive run, so no suite can start between a check and the reset. Started on its own, it re-runs itself under `scripts/db/with-test-lock.ts`, which takes the lock (or refuses) and releases it when the reset ends. Started by a suite that already holds the lock, it gets `SITELEDGER_TEST_LOCK_HELD=1` and verifies in `pg_locks` that the lock really is held before dropping anything.
- The lock is released automatically when the holding process exits or crashes, so there are no stale lock files.
- Separate databases per suite were considered. They would need new database names, guards and grants in `scripts/lib-env.sh` and CI; sequential execution was chosen as the smaller, safer change.
- **Rule:** run `npm run test:integration`, `npm run test:e2e` and `npm run db:test:reset` one after another.

### Verification discipline (permanent, 2026-12-10)
Added after a commit was pushed while a local E2E run had failed (the shell pipeline reported `grep`'s exit code, not the test's).
- Scripts and chained verification commands use `set -euo pipefail`; each verification's own exit code is checked explicitly (not a pipe's last command).
- Never commit or push after a failed verification. Fix, then rerun the failing suite and the full sequence.
- Never weaken, skip or delete assertions to obtain green CI; never disable tests or security scans; never lower the Trivy HIGH/CRITICAL gate or the audit allowlist rules.
- E2E retries stay bounded; waits are condition-based (`expect(...)` on a visible state), never fixed sleeps. TOTP codes are remembered per user across spec files (`tests/e2e/helpers.ts`), so a second sign-in waits for the next code step instead of replaying one.
- Keep the advisory-lock safeguard; never run destructive resets concurrently.

## 6. CI pipeline (GitHub Actions)
`lint (eslint, boundaries, no-float-money rule) → typecheck → unit → integration (Postgres service) → build → e2e smoke (docker compose) → Trivy image scan`. Merge blocked on failure. Nightly: full E2E, perf, backup-restore drill on staging.

## 7. UAT
Owner + accountant run 2 weeks of parallel entry (old book + app) on one site before go-live; daily comparison of cash closing and weekly comparison of site cost.

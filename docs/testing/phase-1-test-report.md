# Phase 1 test report (interim) — 2026-12-09

Machine: MacBook Pro M2, 8 GB RAM, Node 22, PostgreSQL 16 (native). Branch `phase-1/accounting-engine`.
All data is synthetic. Policies recorded by tests (CA approval, owner-expense treatment, migration strategy) are fixtures, not approved policies.

## Results

| Suite | Command | Result |
|---|---|---|
| ESLint | `npm run lint` | pass, 0 warnings |
| TypeScript strict | `npm run typecheck` | pass |
| Unit | `npm test` | **45 / 45** (6 files) |
| Integration (real Postgres) | `npm run test:integration` | **244 / 244** (10 files) |
| Browser E2E (production build, Chrome) | `npm run test:e2e` | **13 / 13** (Phase 0 journeys, UI matrix, XSS, cross-site; Phase 1 setup journey, gu/mobile/dark, read-only access) |
| Database structure | `npm run verify:db` | pass: 26 RLS tables, 13 guard triggers |
| Dependency audit | `npm run audit:check` | 0 unaccepted HIGH/CRITICAL (`exceljs` rejected for its `unzipper` advisory; `fflate` used) |

## Phase 1 coverage

| File | Tests | Covers |
|---|---|---|
| `tests/integration/ledger.test.ts` | 23 | Engine: FY/periods, scenarios A–K, idempotency (canonical hash, concurrency), immutability (incl. owner role), reversal, locked periods + DB backstop, races, P&L guard and authorized adjustment, gap-free numbering, account protection, trial balance |
| `tests/integration/phase1-setup.test.ts` | 20 | Chart templates per legal form; setup status and activation gate; GSTIN checks; voucher lifecycle; approval and segregation of duties; cancel/reverse; locked month; isolation; chart management; import staging (scenario L) |
| `tests/integration/phase1-stakeholders.test.ts` | 14 | Requirements update §11: undecided type/GST; several drafts; no accounts or entries from drafts; independent ownership fields; linked user same-org; owner entries need confirmed people and the policy; owner-wise figures from the ledger; cross-tenant isolation; no personal books; provenance; review before approval (AI reviewer ≠ approver); no invented values; cross-source duplicates flagged not merged, no double posting; unbalanced openings refused; overlap and strategy guards |
| `tests/integration/authz-matrix.test.ts` | +80 | 13 business-setup actions × 6 roles; step-up for CA approval and activation; null-valued blank fields accepted |
| `tests/unit/ledger.test.ts`, `phase1-registries.test.ts` | 15 | FY maths, line checks, CSV/XLSX readers, normalisation, header mapping, fingerprints, intent/policy registries (no default legal form or GST) |
| `tests/e2e/phase1.spec.ts` | 3 | Wizard journey recorded as the contractor's real state (undecided, 3 draft owners, 2 record sources, activation blocked); en/gu × 360/390/1280 × light/dark with no horizontal overflow; read-only user gets "not found" and no menu entry |

## Acceptance checklist (business requirements update §11)
All 13 items are covered by the integration tests above. Browser coverage: draft stakeholders, undecided states, blocked activation and the permission check.

# Phase 1 test report — 2026-12-09 (accounting screens milestone)

Machine: MacBook Pro M2, 8 GB RAM, Node 22, PostgreSQL 16 (native). Branch `phase-1/accounting-engine`.
All data is synthetic. Policies recorded by tests (CA approval, owner-expense treatment, migration strategy) are fixtures, not approved policies.

## Results

| Suite | Command | Result |
|---|---|---|
| ESLint | `npm run lint` | pass, 0 warnings |
| TypeScript strict | `npm run typecheck` | pass |
| Unit | `npm test` | **51 / 51** (8 files) |
| Integration (real Postgres) | `npm run test:integration` | **380 / 380** (11 files) |
| Browser E2E (production build, Chrome) | `npm run test:e2e` | **20 / 20** (Phase 0 journeys, UI matrix, XSS, cross-site; Phase 1 setup journey, gu/mobile/dark, read-only access; Phase 1 accounting journeys) |
| Ledger invariants | `npm run verify:ledger` (test DB, after the suites) | 8 / 8 pass — 11 organizations, 53 entries |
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
| `tests/integration/phase1-accounting.test.ts` | 16 | Duplicate-submit key (same draft, single posting, DB unique, other intent → conflict); incomplete entries → field errors; finish without `voucher.post` refused and rolled back; approval policy → pending, then approved by another user; site scope (list, detail, actions, foreign site); reconciliation checks, general ledger = trial balance = statements, drafts excluded; CSV export permissions (401/403/404), audit, BOM, Gujarati headers; bank detail masking; upload CSRF/permission/content sniffing, formulas kept as text; month reopen needs step-up and a reason |
| `tests/integration/authz-matrix.test.ts` (accounting) | +120 | 20 accounting actions × 6 roles |
| `tests/unit/breadcrumbs.test.ts` | 2 | Phase 1 pages named in the breadcrumb (never "User details"); Phase 0 labels kept |
| `tests/unit/csv.test.ts` | 4 | Formula guard (`= + - @ TAB CR`), numbers passthrough, quoting, BOM |
| `tests/e2e/phase1-accounting.spec.ts` | 7 | Money in / out / transfer → cash & bank, cash book, trial balance and reconciliation checks agree; undo with step-up; accounts; month lock/reopen with reason; CSV staging (formula cell kept as text, bad code flagged, no record button); 360 px gu/en light/dark; data-entry user: drafts only, no reports/old records, no accounting words; tablet 768 px gu-dark/en-light on 6 screens (no overflow); quick-entry system time on a phone (0.66–0.84 s; human time not measured) |
| `tests/e2e/phase1.spec.ts` | 3 | Wizard journey recorded as the contractor's real state (undecided, 3 draft owners, 2 record sources, activation blocked); en/gu × 360/390/1280 × light/dark with no horizontal overflow; read-only user gets "not found" and no menu entry |

## Acceptance checklist (business requirements update §11)
All 13 items are covered by the integration tests above. Browser coverage: draft stakeholders, undecided states, blocked activation and the permission check.

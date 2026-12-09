# Phase 1 completion report — Configuration & ledger core

Date: 2026-12-09 · Branch `phase-1/accounting-engine` (based on `phase-0/signoff-docs`, PR #2, which is still open) · Commit: see §11.
All data in tests and screenshots is **synthetic**. Policies set by tests (CA approval, approval rule, migration strategy) are fixtures, not decisions for any business.
This report claims technical completion of the independent Phase 1 work only. It does **not** claim owner acceptance, CA approval or statutory compliance.

## 1. Status by module

Status categories:
- **Technically complete**: built and tested.
- **Verified**: automated tests and E2E pass.
- **Awaiting owner**: needs a business answer (decision gate).
- **Awaiting CA**: needs the chartered accountant.
- **Blocked from activation**: the mechanism exists but is switched off until a gate opens.
- **Deferred**: a later phase.

| # | Module | Status | Notes |
|---|---|---|---|
| M1 | Baseline review, decision gate | Technically complete · Verified | `docs/phase-1-decision-gate.md`, questionnaire (gu) |
| M2 | Business setup wizard | Technically complete · Verified · **Awaiting owner** (Q1–Q3) | Undecided business type/GST and draft people are supported; activation is refused until the answers and CA approval exist |
| M3 | Chart of accounts (`/accounts`) | Technically complete · Verified · **Awaiting CA** · **Blocked from activation** (G1) | Templates per legal form are drafts, never treated as CA-approved; real-org provisioning needs G1 |
| M4 | Financial years and months | Technically complete · Verified | Lock / reopen (reason + step-up) with history |
| M5 | Journal and posting engine | Technically complete · Verified | Single write path, DB guards, idempotency, immutability, reversal |
| M6 | Entries (`/entries`) | Technically complete · Verified · owner intents **Blocked from activation** (G1/G3) | Quick entry, drafts, approval, record, send back, cancel, undo, history, filters; advanced lines |
| M7 | Cash and bank (`/money`) | Technically complete · Verified | Ledger-derived balances; bank details restricted |
| M8 | Opening balances and old records (`/imports`) | Technically complete · Verified · **Blocked from activation** (G6) · **Awaiting owner** (Q6–Q8, sample files) | Staging, review, approval; recording opening balances is gated |
| M9 | Reports (`/reports`) | Technically complete · Verified | Posted ledger only; reconciliation checks; CSV export |
| M10 | Permissions and security | Technically complete · Verified | §5 |
| M11 | UI/UX and localization | Technically complete · Verified (automated) · **Awaiting owner** (manual review) | §7 |
| M12 | Tests and CI | Technically complete · CI result in §11 | §4 |
| M13 | Documentation | Technically complete | §10 |
| — | GST postings and statutory reports, site P&L, personal books, legal-form-specific posting, owner funding/reimbursement policies, real opening balances, historical migration | **Deferred / blocked** | Gates G1–G4 and G6; Phases 3, 6 and 7 |

## 2. What was built in this phase (screens)

### Entries (`/entries`, `/entries/new`, `/entries/[id]`, `/entries/[id]/edit`)
- Plain-words list, with mobile cards and a desktop table. Filters: status, kind, dates, search. Pagination, and a link to entries waiting for approval.
- Quick entry for money in, money out, transfer, and the owner kinds (gated). The general entry exists only in the advanced view.
  - The amount field is focused first.
  - The last money account used is the default; this default implies no accounting policy.
  - A plain sentence shows what will be recorded.
  - Field errors appear under each field.
  - A double submit is refused by a per-form key and a DB unique index.
- Detail page: details in words; lines with debit/credit only in the advanced view; who prepared, approved, recorded, undid or cancelled; history from the audit log.
- Actions: change draft, send for approval, approve (never your own), send back (reason), cancel (reason), delete draft (confirm), record (confirm), undo (reason + date + step-up).

### Accounts (`/accounts`, `/accounts/[id]`)
- Tree of groups and accounts, with codes and en/gu names. Search, kind and status filters.
- Badges for built-in, heading and inactive accounts. Add or change an account; turn it on or off.
- Protections:
  - built-in codes are fixed;
  - the group is locked once an account is used;
  - accounts mapped to roles cannot be turned off.
- Template and CA-review status are shown on the page.
- Account history as a statement with a date range and CSV. Non-cash accounts open only in the advanced view.

### Cash & bank (`/money`)
- Several cash and bank accounts, with balances as on a date (from recorded entries only).
- Add an account; there is no balance field.
- Bank details are restricted.
- Statements, and a transfer shortcut.

### Reports (`/reports`)
- Simple view: cash book, bank book, entry register, month status.
- Advanced view: trial balance, general ledger, journal register, opening-balance check, and reconciliation checks.
- Date filters, CSV export, and an "accounting not switched on" label.
- Drafts and pending entries are excluded everywhere.

### Months (`/periods`)
- Pick the financial year and see the 12 months with status and entry counts.
- Lock needs a confirmation; reopen needs a reason and step-up; history shows the reasons.
- The database blocks entries in a locked month.

### Old records (`/imports`, advanced view)
- Sources and CSV templates.
- CSV/XLSX upload: content sniffing, 2 MB / 5000 rows, formulas and macros never run.
- Typed rows (manual entry, transcription, or AI-extracted with mandatory human check), each with a source reference.
- Batch page:
  - summary and balance; provenance (SHA-256, who did what);
  - column mapping with re-check;
  - rows by status, with problems in words;
  - problems CSV;
  - mark checked, approve (with duplicate acknowledgement), cancel, keep for reference.
- "Record opening balances" appears only when G6 allows it; otherwise the reason is shown.

## 3. Screenshots (`docs/screenshots/phase-1/`, synthetic data)
- Setup wizard (earlier milestone): `02-…`, `03-…`, `08-…`, `09-…`, plus `owners|review|structure-{en,gu}-{light,dark}-{360,390,1280}`.
- Accounting:
  - `20-entry-money-in-advanced-en-1280`
  - `21-cash-bank-en-1280`
  - `22-reports-checks-en-1280`
  - `23-trial-balance-en-1280`
  - `24-entries-list-en-1280`
  - `25-entry-undone-en-1280`
  - `26-accounts-en-1280`
  - `27-months-en-1280`
  - `28-import-batch-en-1280`
  - `29-entry-money-out-{gu-light,en-dark}-360`
  - `30-cash-bank-{gu-light,en-dark}-360`
  - `31-cash-book-{gu-light,en-dark}-360`
  - `32-entry-draft-only-en-360`
- Phase 0 sign-off screenshots were **not** changed. They are restored after every full E2E run.

## 4. Tests

| Suite | Result |
|---|---|
| ESLint (0 warnings) · TypeScript strict | pass |
| Unit (`npm test`) | **49 / 49** (7 files) |
| Integration, real PostgreSQL (`npm run test:integration`) | **380 / 380** (11 files) |
| E2E, production build, Chrome (`npm run test:e2e`) | **18 / 18** |
| `verify:ledger` on the test DB after the suites | 8 / 8 invariants pass (11 organizations, 53 entries) |

Added in this milestone:
- `tests/integration/phase1-accounting.test.ts` (16 tests): duplicate-submit key (same draft, one posting, DB unique), key reuse with another intent → conflict, incomplete entry → field errors; finish without `voucher.post` → refused, nothing left behind; approval policy → pending, then approved by another user; site scope; reconciliation checks, general ledger = trial balance = statements, drafts excluded; export permissions, audit, BOM, Gujarati headers; bank detail masking; upload CSRF, permission and content sniffing; formulas kept as text; month reopen needs step-up and a reason.
- Authz matrix: +120 rows (20 accounting actions × 6 roles).
- `tests/unit/csv.test.ts`: formula guard, number passthrough, quoting, BOM.
- `tests/e2e/phase1-accounting.spec.ts` (5 journeys): money in / out / transfer → balances, reports, checks and trial balance agree; undo with step-up; accounts; months lock/reopen; CSV staging with a formula cell and a bad code, and no record button; 360 px gu/en light/dark; a data-entry user sees only drafts, no reports or old records, and no accounting words.

## 5. Security review (Phase 1 scope)

| Area | Evidence |
|---|---|
| Cross-tenant | RLS on all 26 tenant tables (`verify:db`); ledger scenario H; isolation tests; export and upload resolve the org from the session only |
| Cross-owner | Owner-wise metrics from the ledger only; personal books do not exist (Phase 3); no role grants personal data |
| Server-side authorization | Every action through `defineAction`; matrix 267 tests; pages `notFound` when not permitted; routes check permissions themselves |
| Site scope | `voucherScope` / `assertVoucherInScope`; test "site scope for limited users" |
| Ledger balancing / exact arithmetic | Engine + DB triggers; Decimal only (lint rule bans `toFixed` on money); `verify:ledger` |
| Numbering concurrency | Gap-free numbering test under concurrency (ledger.test.ts); unique voucher numbers invariant |
| Idempotency | Ledger key with canonical request hash, plus the form `clientKey` |
| Reversal integrity / immutability | DB guards; reversal mirror invariant; tests I and J |
| Period locking | DB guard plus the lock-before-read race test; reopen needs a reason, step-up and audit |
| Import duplicates | Exact duplicates block approval; cross-source matches are warnings with acknowledgement, never merged |
| Report reconciliation | `reconciliationChecks()` on the reports page plus integration test plus `verify:ledger` in CI |
| Export authorization | Per-report permissions, rate limit, audit `report.export`, formula guard, no-store |
| Upload security | Same-origin, permission, size/row limits, rate limit, magic-byte/NUL sniffing, sanitized name, no formula/macro evaluation, original file not stored |
| Audit logging | Every action audited (hash chain verified by `verify:db`); exports audited |
| Step-up | Undo, month reopen, recording opening balances, CA approval and activation |

Known limitations (carried forward from Phase 0):
- the CSP allows inline scripts (F-02);
- no external penetration test;
- no technical branch protection (process only, ADR-0027).

## 6. Accounting verification (reconciliation evidence)
- Integration: after money in 1,000.00, two payments of 250.50 and 0.50, and a 300.00 transfer:
  - all four reconciliation checks pass;
  - the general-ledger closing balance of every account equals the trial balance and the account statement;
  - a 99,999.00 draft appears nowhere.
- E2E (UI):
  - after 25,000.00 in, 1,200.50 out and 10,000.00 to the bank, Cash & bank shows ₹13,799.50 + ₹10,000.00 = ₹23,799.50;
  - the cash book agrees; the trial balance shows "Debits equal credits"; all four checks pass;
  - after undoing the transfer, the total stays ₹23,799.50 and the bank returns to ₹0.00.
- `verify:ledger` passes on everything the test suites posted.

## 7. UI/UX and accessibility
- Mobile-first layouts: sticky save bar, cards on phones, tables in scrollable regions on wider screens. There is no horizontal overflow at 360 px (checked in every screenshot).
- en/gu key parity and placeholder parity are tested. Simple mode contains no accounting vocabulary in either language (CI scan); `acct.*` and `imports.*` are shown only in the advanced view.
- Accessibility basics:
  - one visible `h1` per page;
  - labelled fields and comboboxes;
  - `aria-invalid` and `role=alert` errors;
  - live-region summary;
  - region labels on scrolling tables;
  - visible focus rings.
- Light and dark themes are captured.
- **Not done**: a manual screen-reader pass and an owner usability check of the 10–15 s quick-entry target. That target is a design goal, not a measured result.

## 8. Decision gates (unchanged in this milestone)

| Gate | Needs | Blocks |
|---|---|---|
| G1 | Q1 + Q2 and CA approval of the generated chart | Real-org chart, owner capital/drawings |
| G2 | Q4 (CA) | WIP / expected-loss postings |
| G3 | Q5 | Owner-paid-expense / reimbursement for the real org |
| G4 | Q3 (+ CA for rates) | Tax accounts, GST |
| G6 | Q6–Q8 + sample files + approved strategy | Real opening balances, historical import |

These business facts are kept open, with no assumption made:
- several owners (count unknown);
- legal structure unknown;
- GST unknown;
- mixed historical records;
- future SaaS.

The contractor's organization must not be activated until Q1–Q3 and the CA approval exist.

## 9. Storage audit (read-only, 2026-12-09; nothing deleted)
Free space on `/`: 26 GiB of 460 GiB. Possible clean-up candidates (the owner decides; none were touched):

| Path | Size | Note |
|---|---|---|
| `~/.colima` | 9.4 GiB | Contains the **Furniture ERP** VM. Do not touch. |
| `~/Backups` | 7.1 GiB | Includes the Furniture ERP pre-repair backup. **Must be kept.** |
| `~/.npm` | 6.9 GiB | npm cache; can be pruned with `npm cache clean --force` if space is needed |
| `~/Library/Caches` | 14 GiB | System and app caches (mixed owners) |
| `node_modules` / `.next` / `test-results` | 1.1 GiB / 302 MiB / 28 MiB | Rebuildable project artifacts |
| PostgreSQL 16 data | 744 MiB | Holds the `siteledger`/`siteledger_test` databases and other local databases. Do not delete. |

There were no local Docker builds, and no Docker context was used.

## 10. Documentation updated
- ADR-0032 (accounting screens)
- doc 05 (`client_key`)
- doc 10 (Phase 1 screens and quick entry as built)
- doc 11 (screen/action permission table)
- `docs/migration-foundation.md` (screens)
- `docs/testing/phase-1-test-report.md`
- PROGRESS, HANDOVER, this report

The repository is the project memory; nothing depends on claude-mem.

## 11. Git, CI and PR readiness
- Branch `phase-1/accounting-engine`, pushed. It **depends on PR #2** (`phase-0/signoff-docs`), which is still open and unmerged. Merge order: PR #2 first, then a Phase 1 PR.
- Final commit and CI run: see `docs/HANDOVER.md` (Session 8) and the GitHub Actions run for the branch head.
- The Phase 1 PR has **not** been opened (waiting for PR #2), and nothing has been merged or deployed. Phase 0 owner acceptance is not recorded here.

## 12. Limitations and Phase 2 readiness
Limitations:
- no real business values;
- templates not CA-reviewed;
- no manual accessibility or usability study;
- offline quick-entry queue, photo bills, category chips and site defaults are Phase 2;
- XLSX reading supports plain sheets only (no formulas evaluated, by design).

Phase 2 (sites, quick entry and Rojmel) can start on top of this branch once the owner approves Phase 1. Its staging dependency is C-7. Nothing from Phase 2 was started.

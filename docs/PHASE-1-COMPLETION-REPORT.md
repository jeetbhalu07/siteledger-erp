# Phase 1 completion report — Configuration & ledger core

Date: 2026-12-09 · Branch `phase-1/accounting-engine` (based on `phase-0/signoff-docs`, PR #2, which is still open) · Commit: see §11.
All data in tests and screenshots is **synthetic**. Policies set by tests (CA approval, approval rule, migration strategy) are fixtures, not decisions for any business.
This report claims technical completion of the independent Phase 1 work only. It does **not** claim owner acceptance, CA approval or statutory compliance.

## 1. Status by module

Status categories, as requested for the final verification:
- **A. Technical implementation complete**: built, with tests.
- **B. Automated verification passed**: unit, integration, E2E, `verify:db`, `verify:ledger` and CI.
- **C. Manual owner acceptance pending**: the owner has not reviewed or accepted it. No acceptance is recorded anywhere.
- **D. CA approval pending**: needs the chartered accountant. Every "approval" in tests and in the demo is simulated.
- **E. Actual financial activation blocked**: the mechanism exists, but the contractor's organization stays switched off until the gates open.
- **F. Future-phase functionality deferred**.

The table below uses the shorter labels: Technically complete = A, Verified = B, Awaiting owner = C, Awaiting CA = D, Blocked from activation = E, Deferred = F. **Every module is also C (owner acceptance pending).**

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
| M12 | Tests and CI | Technically complete · Verified (CI green, §11) | §4 |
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
  - tablet: `33-{entries,cash-bank,reports,trial-balance,accounts,months}-{gu-dark,en-light}-768`
- Phase 0 sign-off screenshots were **not** changed. They are restored after every full E2E run.

## 4. Tests

| Suite | Result |
|---|---|
| ESLint (0 warnings) · TypeScript strict | pass |
| Unit (`npm test`) | **51 / 51** (8 files) |
| Integration, real PostgreSQL (`npm run test:integration`) | **380 / 380** (11 files) |
| E2E, production build, Chrome (`npm run test:e2e`) | **20 / 20** (incl. 7 Phase 1 accounting tests) |
| `verify:ledger` on the test DB after the suites | 8 / 8 invariants pass (11 organizations, 53 entries) |

Added in this milestone:
- `tests/integration/phase1-accounting.test.ts` (16 tests): duplicate-submit key (same draft, one posting, DB unique), key reuse with another intent → conflict, incomplete entry → field errors; finish without `voucher.post` → refused, nothing left behind; approval policy → pending, then approved by another user; site scope; reconciliation checks, general ledger = trial balance = statements, drafts excluded; export permissions, audit, BOM, Gujarati headers; bank detail masking; upload CSRF, permission and content sniffing; formulas kept as text; month reopen needs step-up and a reason.
- Authz matrix: +120 rows (20 accounting actions × 6 roles).
- `tests/unit/csv.test.ts`: formula guard, number passthrough, quoting, BOM.
- `tests/unit/breadcrumbs.test.ts`: Phase 1 pages get their own names in the breadcrumb (regression for the "User details" label found in the final review).
- `tests/e2e/phase1-accounting.spec.ts` (7 tests). Final review added two: a 768 px tablet check in gu-dark and en-light across 6 screens, and the timed quick entry. The 5 journeys: money in / out / transfer → balances, reports, checks and trial balance agree; undo with step-up; accounts; months lock/reopen; CSV staging with a formula cell and a bad code, and no record button; 360 px gu/en light/dark; a data-entry user sees only drafts, no reports or old records, and no accounting words.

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
- Manual-review demo (`npm run demo:seed`, development DB, synthetic). The balances computed through the metric registry match a hand calculation:
  - bank: 12,00,000.00 capital + 2,50,000.00 − 50,000.00 − 45,250.75 = **₹13,54,749.25**;
  - cash: 50,000.00 − 32,000.00 − 1,850.50, with 700.00 paid and undone = **₹16,149.50**;
  - the ₹9,999.00 draft is excluded;
  - all four checks pass; `verify:ledger` on the development DB: 8/8 (1 organization with entries, 11 entries).
- Database structure (`verify:db`, development DB):
  - 11/11 migrations; 32 tables; 26 with row-level security;
  - 19 triggers, of which 13 are ledger guards; 28 CHECK constraints;
  - the app role cannot alter the audit log or bypass RLS; sessions run in UTC; audit hash chains intact.

### Integrity review (final verification)

| Property | How it is guaranteed | Evidence |
|---|---|---|
| Balanced entries | Engine refuses unbalanced lines; DB trigger checks totals on post | ledger tests A–K; `verify:ledger` #1–3 |
| Exact arithmetic | `Prisma.Decimal` / `NUMERIC(18,2)`; lint bans `toFixed`/float on money; amounts are strings over the wire | unit + lint; SQL sums in `verify:ledger` |
| Concurrent posting and locking | Period row locked `FOR UPDATE` while posting; advisory lock per numbering series; DB guard rejects posting into a locked month | race tests in `ledger.test.ts` |
| Duplicate submission | Ledger idempotency key with request hash, plus form `clientKey` with a unique index | `phase1-accounting.test.ts` |
| Voucher numbering | Gap-free per type and FY under concurrency | ledger tests; `verify:ledger` #8 |
| Posted-entry immutability | DB triggers block update/delete of posted entries and lines, including from the owner role | ledger tests; `verify:db` |
| Reversal integrity | Reversal mirrors the original; only once | ledger tests I/J; `verify:ledger` #5–6 |
| Tenant isolation | RLS on 26 tables; org from session only | isolation tests; `verify:db` |
| Owner privacy | Owner-wise figures only from the business ledger; personal books do not exist yet; no role grants them | stakeholder tests |
| Account/report reconciliation | `reconciliationChecks()`, GL = TB = statements | integration + E2E + demo |
| Drafts excluded | Reports read journal entries only; drafts and pending vouchers have no entry (`verify:ledger` #7) | integration (99,999 draft), demo (9,999 draft) |
| Import staging and duplicates | Staging never writes the ledger; exact duplicates block approval, cross-source matches warn | stakeholder/setup tests |
| CSV formula injection | `src/lib/csv.ts` guard on every exported cell | unit + integration |
| Upload validation | Same-origin, permission, limits, rate limit, content sniffing | integration |
| Activation gates | G1–G6 checked in services and actions; the contractor's org is undecided and inactive | setup tests, `phase1.spec.ts` |

`verify:ledger` runs inside `BEGIN READ ONLY` (it cannot write) and is a CI step, "Ledger reconciliation invariants", after the integration tests. None of this is a statutory-compliance claim; that needs professional (CA) review.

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
- Light and dark themes are captured, at mobile 360, tablet 768 and desktop 1280 widths.
- **Found and fixed in the final review:**
  1. Tables on Phase 1 pages widened the whole page at 768 px with the sidebar open, instead of scrolling inside their region. Cause: page grids used an implicit `auto` column. Fixed with `grid-cols-1`, and the new tablet E2E guards against it.
  2. The breadcrumb called every Phase 1 detail and report page "User details" (a Phase 0 fallback). Fixed with proper names, and covered by a unit test.
- Gujarati: an automated scan of all 1,085 keys finds no untranslated text, apart from product names (Tally, Google Sheets, SiteLedger) and ICU plural syntax. A native-speaker proofread is still **pending (owner)**.
- **Quick-entry measurement.** Common workflow: money out with amount, "paid for", Record; the cash account is pre-filled.
  - Measured system time on a 360 px phone viewport: page load + save + confirmation = **0.66–0.84 s** per entry (3 runs; E2E "quick entry: system time").
  - It takes 3 inputs: type the amount, pick "paid for" (2 taps), tap Record.
  - Human typing and decision time has **not been measured**, so **the 10–15 s target is not claimed as achieved**. It needs a timed session with the owner or a supervisor (pending).
- **Not done**: a manual screen-reader pass.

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
Free space on `/`: 25 GiB of 460 GiB at the final check (26 GiB at the first). Possible clean-up candidates (the owner decides; none were touched):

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
- `docs/runbooks/demo-review.md` (demo for manual review); CLAUDE.md (`verify:ledger`, `demo:seed`)
- PROGRESS, HANDOVER, this report

The repository is the project memory; nothing depends on claude-mem.

## 11. Git, CI and PR readiness
- Branch `phase-1/accounting-engine`, pushed.
- CI on `17a17b5`: run [48343274483](https://github.com/jeetbhalu07/siteledger-erp/actions/runs/48343274483). All three jobs green:
  - **secrets-scan** (full-history gitleaks);
  - **verify**: lint, shellcheck, typecheck, unit, integration, `verify:db`, `verify:ledger`, build, E2E, dependency audit;
  - **images**: BuildKit build, Trivy HIGH/CRITICAL gate, full-stack smoke test.
  The commit that adds this final-verification section has its own CI run; its SHA and URL are reported with the hand-over, because a commit cannot contain its own SHA.
- **Dependency on PR #2.**
  - PR #2 (`phase-0/signoff-docs` → `main`) is OPEN, mergeable, CI green, with no review yet. It is one docs commit, `9aa0fce`, on top of `main`.
  - This branch contains that commit plus the Phase 1 commits. Compared with PR #2's head, it changes 150 files: `src`, `tests`, `messages`, `docs`, `prisma`, `scripts`, `ci.yml` (one `verify:ledger` step), `package.json` and `package-lock.json` (adds only `fflate` and scripts).
- **Safe integration plan** (each step needs the owner's written approval):
  1. The owner reviews and approves PR #2, which is merged with a **merge commit**, as PR #1 was. Do not squash: that would rewrite `9aa0fce` and make the Phase 1 diff repeat the Phase 0 docs.
  2. CI runs green on `main`.
  3. The Phase 1 PR is opened from `phase-1/accounting-engine` into `main`. Its diff then contains only the Phase 1 commits; check that before review.
  4. CI must be green on the PR's last commit.
  5. The owner approves in writing and merges.
  - If PR #2 is squashed or changed instead, rebase this branch onto the new `main` (no force-push to shared branches without approval) and re-run CI.
- Integration status (update): PR #2 was merged with a merge commit, `0239a1b`, on the owner's written approval; `main` CI is green (run 48351941218).
- The Phase 1 PR [#3](https://github.com/jeetbhalu07/siteledger-erp/pull/3) was merged into `main` with a merge commit, **`b84d493`**, on the owner's written approval (2026-12-10). `main` CI: [run 48488661080](https://github.com/jeetbhalu07/siteledger-erp/actions/runs/48488661080) green (secrets-scan; verify: lint, shellcheck, typecheck, unit, integration, `verify:db`, `verify:ledger`, build, E2E, dependency audit; images: BuildKit build, Trivy HIGH/CRITICAL ×3, full-stack smoke). Nothing is deployed.
- **The merge is technical integration only.** It is not owner acceptance of Phase 1 and not a CA approval: both remain pending.
- Phase 0 and Phase 1 owner acceptance are **not** recorded.

## 12. Limitations and Phase 2 readiness
Known bugs: none open. The two found in the final review are fixed (§7).

Remaining security findings, carried from Phase 0 and unchanged:
- F-02: inline scripts are allowed by the CSP (narrowed);
- F-04 and F-06: deferred to Phase 8;
- no technical branch protection (process only);
- no external penetration test.

Limitations:
- no real business values;
- templates not CA-reviewed;
- no manual accessibility or usability study;
- offline quick-entry queue, photo bills, category chips and site defaults are Phase 2;
- XLSX reading supports plain sheets only (no formulas evaluated, by design).

**Phase 2 readiness: technically ready, not started.** Phase 2 (sites, quick entry and Rojmel) builds on the voucher engine, entry form, metric registry and site scoping delivered here. It can start once:
1. PR #2 and the Phase 1 PR are approved and merged;
2. the owner accepts Phase 1 after manual review.

Its staging dependency is C-7. Its owner-related entries stay behind G1/G3 until Q1–Q5 are answered.

## 13. Manual review environment
- App: <http://localhost:3000> (production build, development database).
- Demo: `DEMO – Sample Builders (synthetic)`. Runbook: `docs/runbooks/demo-review.md`.
- Sign-in details: `.secrets/demo.json` (local, git-ignored, mode 600). They are one-time passwords: the first sign-in forces a new password, and 2FA setup for the owner and accountant. There is no test bypass.
- All business values and the "CA approval" in the demo are **simulated and labelled**. The contractor's real organization was not touched or activated.

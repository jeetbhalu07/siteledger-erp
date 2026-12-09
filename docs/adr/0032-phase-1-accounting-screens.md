# ADR-0032 — Phase 1 accounting screens: plain-words UI, duplicate-submit keys, audited exports, upload route

Status: Accepted (2026-12-09, Phase 1). Builds on ADR-0008, 0011, 0012, 0028, 0029 and 0031.

## Context
Phase 1 needed screens over the existing services for these areas:
- entries;
- accounts;
- cash and bank;
- reports;
- months;
- old records.

The screens must keep the existing rules:
- one posting path;
- every figure comes from the metric registry;
- simple mode uses no accounting vocabulary;
- every action is authorized on the server;
- nothing posts before the gates allow it.

## Decisions
1. **One write path.** Entry screens call `src/features/accounting/actions.ts` (all through `defineAction`). Those call `src/modules/vouchers` and then the ledger engine. "Record" in the quick form is `finishVoucher()`:
   - when the `approval.vouchers` policy is on, it submits the entry for approval;
   - otherwise it posts, after authorizing `voucher.post`.
   - If finishing fails, the whole transaction (draft included) rolls back, so an incomplete entry is never left silently half-done.
2. **Duplicate submits.** Each entry form creates a UUID `clientKey` once and sends it with the save.
   - A repeated save with the same key returns the same voucher. The same key with a different intent is a CONFLICT.
   - `voucher(organization_id, client_key)` is unique (migration `20261210090000_voucher_client_key`), and the existing `voucher_guard` freezes the column once posted.
   - The ledger-level idempotency key (ADR-0028) still protects posting.
3. **Vocabulary split.** The only namespaces that contain debit/credit/journal/ledger/voucher words are `acct.*` (accounting terms) and `imports.*` (the old-records screens).
   - They are rendered only in the advanced view: the pages call `notFound`/`AdvancedOnly`, the nav item is `advancedOnly`, and other components branch on `uiMode`.
   - The CI vocabulary scan exempts exactly these namespaces plus `audit.*`.
   - Simple screens show "money in / money out / balance" and plain status words: Recorded, Undone.
4. **Figures.** Pages and exports read only from `src/modules/reports/metrics/ledger.ts`, which covers balances, statements, general ledger, journal register, trial balance, opening verification, period status and reconciliation checks.
   - Reports use posted ledger lines only; drafts and pending entries never appear.
   - `reconciliationChecks()` recomputes from lines: entries balance, trial balance agrees, total debits equal total credits, and cash/bank balances equal the trial-balance cash/bank accounts.
5. **CSV exports** (`/api/export/[report]`) run these steps in order:
   1. session and setup check;
   2. per-report permissions (advanced reports also need `ui.advanced`);
   3. rate limit;
   4. tenant transaction;
   5. metric registry;
   6. a `report.export` audit entry with its parameters.
   - Every cell passes a formula guard (`src/lib/csv.ts`: `' ` prefix for `= + - @ TAB CR` unless the cell is a plain number).
   - The file starts with a BOM for Gujarati in Excel and is sent with `no-store` and `nosniff`.
   - Bank branch and IFSC appear only for `cashbank.manage`.
6. **Uploads** go through a route handler (`/api/imports/upload`) instead of a server action, because of the 1 MB action body limit. The handler:
   - checks the request is same-origin (CSRF) and authorizes `import.run`;
   - enforces size and row limits (`src/modules/imports/limits.ts`) and a rate limit;
   - sniffs the content (an XLSX must be a zip; a CSV must contain no NUL bytes in its first 4 KB);
   - sanitizes the file name.
   - Formulas and macros are never evaluated: cells are read as stored text.
   - The original file is not stored; only its SHA-256 is kept as provenance.
7. **Months.** Locking needs a confirmation. Reopening needs a written reason and step-up; both are audited, and the reason is shown in the history.
8. **`npm run verify:ledger`** checks these invariants over every organization, read-only through the owner connection:
   - entries balance and match their stored totals;
   - every line is one-sided;
   - the trial balance agrees per book;
   - each reversal mirrors its original, and nothing is reversed twice;
   - voucher and entry statuses agree;
   - voucher numbers are unique.
   CI runs it after the integration suite.

## Consequences
- A new accounting term in a simple-mode namespace fails CI. Advanced-only text must go into `acct.*`.
- Report numbers can be reproduced by the reconciliation checks and by `verify:ledger`. A mismatch is visible on the reports page (advanced view) and fails CI.
- Uploading historical data never touches the ledger. Recording opening balances stays behind gate G6, `import.approve`, `voucher.post` and step-up.

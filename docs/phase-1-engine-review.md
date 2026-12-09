# Phase 1 — Accounting engine review (M5)

Date: 2026-12-09. Scope: `src/modules/ledger`, migrations `20261209120000_ledger_core` and `20261209120100_ledger_request_hash`. Reviewer: development (internal review).
**This review is technical. It does not establish statutory compliance (Companies Act, Income-tax, GST, AS/Ind AS). That needs the business's CA.**

| # | Area | Finding | Evidence / action |
|---|---|---|---|
| 1 | Balanced entries (DB) | Enforced by the deferred constraint trigger at commit: ≥ 2 lines, Σdebit = Σcredit, lines = control totals. The engine runs it `IMMEDIATE` so errors surface in the request. Bypassing the engine as the app role is also rejected. | `ledger.test.ts` F, "database invariants" |
| 2 | Tenant isolation | RLS `tenant_isolation` on 7 tables. Composite `(organization_id, id)` FKs: a line cannot reference another tenant's entry, account or site, even with the owner role. | H; `verify:db` |
| 3 | Concurrent posting | Number allocation and advisory locks are tested with 5–20 parallel requests. | G, numbering test |
| 4 | Idempotency fingerprint | **Fixed in review.** The hash covered the raw parsed object, so `null` vs absent and `"10"` vs `"10.00"` produced different hashes. It is now an explicit canonical tuple (versioned `post/v1`, `reverse/v1`). Equivalent requests replay; any material change is rejected. | G (extended) |
| 5 | Numbering under rollback | The counter row is updated inside the posting transaction, so a rollback restores it: no gaps. | "is atomic … no consumed number" |
| 6 | Period-locking race | **Fixed in review.** `setPeriodStatus` read the status before taking the row lock; it now locks first. Inserts take `FOR SHARE` on the period (trigger), and a lock takes `FOR UPDATE`, so a lock waits for in-flight postings, and later postings see LOCKED (READ COMMITTED re-check). | "period locking race" test |
| 7 | Immutability | UPDATE/DELETE on lines and DELETE on entries are revoked from the app role and blocked by triggers for every role. Entry update is allowed only POSTED → REVERSED, and only when a reversal exists. Lines cannot be added later (control totals). | I |
| 8 | Reversal integrity | Mirror lines; same book, intent and `affects_pnl`. One reversal per entry (unique). A reversal of a reversal is refused. | J |
| 9 | Decimal precision | NUMERIC(18,2); wire strings `^\d{1,16}(\.\d{1,2})?$`; decimal.js; HALF_UP via `moneyString()`. A total beyond NUMERIC(18,2) fails the transaction (no silent truncation). | unit tests |
| 10 | Authorization | The engine is not exposed through any action yet. Every action added in M6+ goes through `defineAction` with a ledger permission, and step-up for reversal and period changes. Covered by the authz matrix when added. | M10 |
| 11 | Audit consistency | Post, reverse, FY create, period lock/reopen write audit rows in the same transaction (rolled back together). | K (audit rows) |

## Account-class restriction (P&L guard): legitimate adjustments
- The guard applies only to entries whose **intent declares `affects_pnl = false`** (transfers, owner funding, loans). An accountant's authorised adjustment uses an intent that declares `affects_pnl = true` (e.g. `ADJUSTMENT`, `MANUAL_JOURNAL`) and is not blocked.
- Test: "authorized P&L adjustments are not blocked".
- In M6 the advanced journal (which may touch P&L) needs `voucher.create` + `ui.advanced`. Each intent's `affects_pnl` flag is fixed in code by the intent registry, never chosen by the user in simple mode.

## Correction workflow (reversal restrictions)
1. A wrong posted entry → **Cancel** (reversal). This needs `voucher.reverse` + step-up + a reason. It posts in an open period, even if the original's period is locked.
2. Then post the correct entry as a new voucher.
3. A reversal itself cannot be reversed. If a cancellation was a mistake, post the original again as a new voucher, referencing the old number in the narration. History stays complete and nothing is deleted.
4. A posting in a locked period can be corrected only by a reversal in an open period, or after an authorised, audited reopen (`period.reopen` + step-up + reason).

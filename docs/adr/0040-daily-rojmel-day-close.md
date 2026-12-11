# ADR-0040 — Daily Rojmel and day-end cash counts (record only)

Status: Accepted (2026-12-11, Phase 2 Package 4). Implements P2-M8 and P2-M9 (with ADR-0037). N9 stays unresolved: counts are **recorded only**.

## Context
The owner and supervisors need one day's cash and bank on a phone, and a day-end cash count with any difference shown. The ledger is the only source of money truth (ADR-0001/doc 08). N9 (what to do with a difference) is a CA decision that has not been taken, and doc 08 §9 originally said differences "post to CASH_SHORT_EXCESS after approval".

## Decision
1. **No second ledger.** The Rojmel (`/rojmel`) is a read model built by the metric registry (`src/modules/reports/metrics/rojmel.ts`) from POSTED journal lines of the business book only:
   - per cash/bank account: opening (before the day), in, out, closing; closing = opening + in − out, the same figures as the cash book (`accountStatement`);
   - per group (cash, bank): received and paid apart from **moves between own accounts** (TRANSFER intent and its reversals). Cash ↔ cash moves cancel out in the cash total; cash → bank shows as moved out of cash and moved into bank. Transfers are never income or spending;
   - spending by category counts **expense-class lines only** (bill payments, advances and transfers are money movement, not spending);
   - drafts, entries waiting for approval and approved-but-unrecorded entries are listed apart and are in **no total**;
   - a site filter lists that site's entries only; opening/closing are per account, not per site, and are not shown for a site.
2. **Visibility.** People who see every site *and* hold `reports.finance.read` see every cash and bank account. Everyone else sees only the supervisor cash accounts they hold (`custodian_membership_id = their membership`). RLS keeps organizations apart; this rule sits on top (`src/modules/cash/access.ts`).
3. **Supervisor cash use.** A supervisor cash account can be used in an entry only by its holder or by someone who sees every site (`cash_custody_not_yours`); shared office accounts keep their existing rule. The holder is fixed for the account's life (DB trigger) and must be a member of the same organization; one account per member; cash group only (CHECK). Policy `cash.custody` (doc 15 #9) defaults to on and only governs creating new accounts.
4. **Day-end cash count** (`cash_day_close`), per cash account and date:
   - expected cash is read from the ledger at submit, together with a **fingerprint** (count and debit/credit sums of posted lines up to that day). The user's figure must match the current fingerprint, else `cash_close_stale` (entries changed while counting);
   - difference = counted − expected (DB CHECK, exact NUMERIC(18,2)); a non-zero difference needs an explanation (app + DB CHECK);
   - one live count per account and day (partial unique index + advisory lock, so concurrent submissions give one count and `cash_close_exists` for the rest);
   - review by `cash.close.review`, never by the submitter (app + DB CHECK), and only while the fingerprint still matches;
   - reopen with a reason (audited); the reopened count stays as history and the day can be counted again;
   - counts, reviews and reopens are append-only: counted figures frozen, REOPENED immutable, no delete (trigger + no DELETE grant).
5. **N9 — record only.** Saving, reviewing or reopening a count never creates an entry, never changes a balance, never creates income, expense, suspense, owner or wage items. Any correction is a normal entry through the usual approval path. This is enforced in the database (migrations `20261213130000_phase2_cash_count_never_posts` and `20261213140000_phase2_cash_count_guard_hardening`): a count, review or reopening and any new `journal_entry`, `journal_line` or `voucher` can never share a transaction, **in either order**. The marks are rows in `guard_tx` keyed by the top-level transaction id, written only by SECURITY DEFINER trigger functions; the application role has no access to `guard_tx`, cannot disable triggers (not the table owner) and cannot change `session_replication_role`. Committed rows are inert (ids are never reused) and may be pruned by the owner role.
   - Reports page (`reconciliationChecks`): `rojmel_matches_books` (Rojmel closing cash and bank = balances, movements add up) and `cash_counts_never_post` (guard triggers present and enabled, no entry sourced from a count).
   - `npm run verify:ledger` (CI, after the integration tests; `src/modules/ledger/invariants.ts`): transfers touch only cash and bank accounts; every count whose ledger figures are still current states exactly the ledger's cash; the N9 guard triggers are present and enabled.
   - Correction (pre-merge review, 2026-12-11): the first version of this ADR said `verify:ledger` ran the two `reconciliationChecks`; it did not. The SQL invariants above were added and are tested.
6. **Back-dated entries and reversals** (doc 15 N10): recording into a counted day is **not blocked** (the period lock, `trg_period_lock`, remains the only posting lock). The count is shown as "changed after count", review is refused (`cash_close_changed`) and the count must be reopened and counted again. A locked month allows neither new counts nor reopening.
7. **Day close ≠ month lock.** Counting a day never locks anything; there is no automatic lock.
8. Count photos use the file purpose `cash-count-document`: readable only by people who can see that cash account (the uploader until linked), every download audited, location/camera metadata removed like other images.

## Consequences
- Doc 08 §9 is reconciled: differences are recorded and shown only until N9 is decided.
- Supervisors get `rojmel.read` and `cash.close`; accountants also `cash.close.review`; owner and super admin have all three. Data entry and read-only roles have none.
- If the owner later wants back-dated entries into a reviewed day to be blocked, that is a new posting gate (N10) and needs its own decision; the flag-and-recount behaviour stays the default.

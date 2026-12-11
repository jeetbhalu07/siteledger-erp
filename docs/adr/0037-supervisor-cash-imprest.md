# ADR-0037 — Supervisor cash (imprest)

Status: Accepted (2026-12-10, Phase 2). Default from doc 15 #9 (can be turned off).

## Decision
- Each eligible supervisor can have a dedicated **cash account**, a cash-group account in the chart with `custodian_membership_id` set. It is created by someone with `cashbank.manage`.
- **Giving cash** to a supervisor is a `TRANSFER` (office cash/bank → supervisor cash). **Cash returned** is a `TRANSFER` back. Neither touches income or expense (doc 08 §4 rule 5; the DB guard against P&L lines on non-P&L intents applies).
- **Supervisor spending** is `MONEY_OUT` from their cash account, with category and site. It is recorded through the ledger like any entry, following approval rules.
- **Balances** come only from the ledger (metric registry). The supervisor sees their own cash account; others need `cashbank.manage` or `reports.finance.read`.
- **Daily cash count** (day close) works per cash account, including supervisor accounts.
- This is business cash held by a person. It is **not** an owner personal book (Phase 3).

## Implementation (2026-12-11, Package 4 — see ADR-0040)
- `account.custodian_membership_id` (cash group only, CHECK; one per member, unique index; same organization and fixed for the account's life, trigger `account_custodian_guard`). Created at `/rojmel/custody` by `cashbank.manage`; starts at zero (no opening amount).
- Policy key `cash.custody` (`{ enabled }`, default on, owner decision via `accounting.policy.manage`); turning it off stops new accounts only — existing accounts, balances and history stay.
- Visibility: people on every site with `reports.finance.read` see all cash/bank; everyone else only the cash they hold. Use in entries: only the holder or someone on every site (`cash_custody_not_yours`); entry screens offer only usable accounts and default a supervisor's cash to their own account.
- "Give cash" / "Return cash" open quick entry as a TRANSFER pre-filled with the supervisor's account. The supervisor summary shows given, returned, paid out, received, spending by site and the last count, all from the ledger.
- The "supervisor cash on the home screen" item moves to the dashboard work (P2-M11).

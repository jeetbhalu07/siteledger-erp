# ADR-0037 — Supervisor cash (imprest)

Status: Accepted (2026-12-10, Phase 2). Default from doc 15 #9 (can be turned off).

## Decision
- Each eligible supervisor can have a dedicated **cash account**, a cash-group account in the chart with `custodian_membership_id` set. It is created by someone with `cashbank.manage`.
- **Giving cash** to a supervisor is a `TRANSFER` (office cash/bank → supervisor cash). **Cash returned** is a `TRANSFER` back. Neither touches income or expense (doc 08 §4 rule 5; the DB guard against P&L lines on non-P&L intents applies).
- **Supervisor spending** is `MONEY_OUT` from their cash account, with category and site. It is recorded through the ledger like any entry, following approval rules.
- **Balances** come only from the ledger (metric registry). The supervisor sees their own cash account; others need `cashbank.manage` or `reports.finance.read`.
- **Daily cash count** (day close) works per cash account, including supervisor accounts.
- This is business cash held by a person. It is **not** an owner personal book (Phase 3).

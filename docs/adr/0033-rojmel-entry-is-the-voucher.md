# ADR-0033 — A Rojmel entry is the voucher (no second transaction table)

Status: Accepted (2026-12-10, Phase 2). Supersedes the `RojmelEntry` sketch in doc 05.

## Context
Doc 05 sketched a separate `RojmelEntry` table (direction, category, party, mode, accounts, status, journalEntryId). Phase 1 already ships the `Voucher` source document. It has intents, a lifecycle (draft → pending → approved → posted → reversed/cancelled), approval with segregation of duties, the `clientKey` against double submits, and site-tagged lines that post only through `src/modules/ledger`.

## Decision
- The daily Rojmel **is the list of vouchers** of the quick intents (`MONEY_IN`, `MONEY_OUT`, `TRANSFER`), filtered by date, money account, site, category, party and user.
- `voucher` gains operational columns:
  - `category_id`, `party_id`, `payment_mode` (CASH/BANK/UPI/CHEQUE/OTHER);
  - `person_responsible_id`;
  - `repeat_of_id`: provenance of a repeated entry; it never copies status or approval.
- Attachments link to a voucher through `attachment.owner_type = 'voucher'`.
- There is **no second source-document table** and no second write path. Doc 08 §4 rule 9 (one posting per source document) holds as is.
- Figures in the Rojmel come from posted journal lines (metric registry). Draft and pending vouchers are shown as indicators, never in balances.

## Consequences
- doc 05 is updated: `RojmelEntry` is replaced by these voucher columns.
- Advanced users see the same entries as vouchers; simple users see the Rojmel words.

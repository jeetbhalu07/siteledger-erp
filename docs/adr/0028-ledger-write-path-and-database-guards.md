# ADR-0028 — Ledger write path, database guards and idempotency

Status: Accepted (2026-12-09, Phase 1 M4/M5). Extends ADR-0002, ADR-0004, ADR-0008, ADR-0016.

## Context
The Phase 1 brief requires one central double-entry engine, with the critical invariants enforced in the database, exact decimal money, immutable postings, locked periods, duplicate-posting prevention and strict tenant isolation.

## Decision
1. **One writer.** `src/modules/ledger/service.ts` (`postEntry`, `reverseEntry`, `createFiscalYear`, `setPeriodStatus`) is the only code that writes `journal_entry`, `journal_line`, `fiscal_year`, `accounting_period` and `number_sequence`. Callers pass their own transaction, so a posting commits atomically with its source document.
2. **Database guards** (migration `20261209120000_ledger_core`). They apply to the app role and the owner role alike:
   - RLS `tenant_isolation` on all 7 new tables;
   - composite `(organization_id, id)` foreign keys, so a line cannot reference another tenant's entry, account or site;
   - `journal_line_one_sided`: non-negative amounts, exactly one side non-zero;
   - a deferred constraint check at commit: ≥ 2 lines, debit = credit, lines equal the entry's `line_count`/`total_amount`, and the P&L guard (an `affects_pnl = false` intent may not touch INCOME/EXPENSE). The engine runs it `IMMEDIATE` so errors surface inside the request;
   - control totals stop anyone adding lines to an entry after its transaction commits;
   - immutability:
     - lines can't be updated or deleted;
     - entries can't be deleted;
     - the only allowed update is `status` POSTED → REVERSED, and only when a reversal exists;
     - the app role additionally lacks UPDATE/DELETE privileges on these tables;
   - a period that is locked, or a FY that is closed, rejects inserts. The entry date must lie inside its period. Period and FY dates are immutable, and FYs cannot overlap;
   - accounts:
     - an account with postings can't be deleted or change its type, and can't become a group;
     - a system account can't be deleted, and its code is protected;
     - the parent must be a group account of the same book and type, with no cycles;
     - inactive and group accounts can't receive postings;
   - `book_personal_not_enabled`: personal books can't be created until owner-only RLS exists (Phase 3, ADR-0010).
3. **Idempotency.**
   - `unique(organization_id, idempotency_key)` + `request_hash` (sha256 of the canonical request).
   - A replay with the same content returns the original entry. A replay with different content is rejected (`ledger_idempotency_mismatch`).
   - Concurrent requests with one key are serialized by `pg_advisory_xact_lock`.
   - One posted entry per source document: partial unique index on (`source_type`, `source_id`) WHERE POSTED.
4. **Numbering.** `number_sequence` per (organization, `TYPE:FY`), incremented with `INSERT … ON CONFLICT DO UPDATE` inside the posting transaction. The row lock makes numbers gap-free: a rollback returns the number. The neutral prefixes (RV/PV/CV/JV/OB/RE) become policy-overridable in M6.
5. **Money.**
   - `NUMERIC(18,2)` in the DB; decimal strings on the wire, validated as `^\d{1,16}(\.\d{1,2})?$`;
   - decimal.js in code; `moneyString()` gives the canonical form (HALF_UP to paise);
   - JS numbers are rejected at the schema boundary.

## Consequences
- Corrections are always reversal + new entry. Reversals post in an open period, even if the original's period is locked.
- Report code reads posted lines only. Stored balances do not exist.
- Adding voucher types used by later modules (sales, purchase, wage…) needs an enum migration.

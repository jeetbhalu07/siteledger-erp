# ADR-0002: Double-entry ledger as the single source of financial truth

- **Status:** Accepted
- **Date:** 2026-12-08

## Context
Excel-era double counting; need for provable correctness.

## Decision
Every money event posts a balanced JournalEntry via ledger.postVoucher() in the same DB transaction as its source document. Reports read the ledger.

## Consequences
Trial balance proves correctness; every module depends on the ledger API.

# ADR-0003: Site, party, cost head and owner as ledger-line dimensions

- **Status:** Accepted
- **Date:** 2026-12-08

## Context
Need site-wise, owner-wise, party-wise P&L without separate books per site.

## Decision
JournalLine carries siteId, partyId, costHeadId; JournalEntry carries paidVia/paidByPartyId.

## Consequences
Site P&L is a filtered query; inter-site transfers are ordinary lines.

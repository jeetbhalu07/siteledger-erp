# ADR-0006: Overhead allocation and projections as a reporting overlay

- **Status:** Accepted
- **Date:** 2026-12-08

## Context
Allocation method may change; must not distort the ledger.

## Decision
Metric registry computes allocation at read time; nothing posted.

## Consequences
Business profit is unaffected; method can be switched any time.

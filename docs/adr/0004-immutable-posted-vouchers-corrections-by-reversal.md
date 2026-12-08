# ADR-0004: Immutable posted vouchers; corrections by reversal

- **Status:** Accepted
- **Date:** 2026-12-08

## Context
Audit integrity; fraud prevention.

## Decision
DB triggers reject UPDATE/DELETE of posted lines; 'Cancel/Correct' in Simple mode generates reversal + new entry.

## Consequences
Slightly more rows; complete history.

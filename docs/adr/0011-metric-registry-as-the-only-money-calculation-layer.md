# ADR-0011: Metric registry as the only money-calculation layer

- **Status:** Accepted
- **Date:** 2026-12-08

## Context
Owner instruction: no duplicate financial calculations.

## Decision
src/modules/reports/metrics exports one function per metric; UI/routes may not query money directly (lint rule); parity tests across surfaces.

## Consequences
Consistent numbers everywhere; new screens need registry metrics first.

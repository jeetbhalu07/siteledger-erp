# ADR-0005: Perpetual inventory with weighted-average cost per location

- **Status:** Accepted
- **Date:** 2026-12-08

## Context
Construction materials, site stores, transfers.

## Decision
StockMove + StockBalance maintained in the same transaction; WAC per (material, location).

## Consequences
Purchases are assets until consumed; avoids double counting.

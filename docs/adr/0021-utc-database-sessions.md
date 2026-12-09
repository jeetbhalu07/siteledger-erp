# ADR-0021: Database sessions run in UTC

- **Status:** Accepted
- **Date:** 2026-12-08

## Context
Under an IST session time zone, the `pg` adapter ignored the offset of `timestamptz` values, so audit times were shifted by +5:30.

## Decision
- Migration `20261208120000_utc_sessions` runs `ALTER DATABASE … SET timezone = 'UTC'`; restores re-apply it.
- All storage is UTC; conversion to Asia/Kolkata happens only when formatting (`src/lib/dates.ts`).
- `verify-db` and an integration test assert `TimeZone = UTC`.

## Consequences
- Any new database (restore, test, production) must have the setting; `restore.sh` applies it.
- Dev rows written before the fix have skewed timestamps (dev only).

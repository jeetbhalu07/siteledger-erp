# ADR-0013: Mobile-first PWA with offline draft queue in MVP

- **Status:** Accepted
- **Date:** 2026-12-08

## Context
Sites with weak connectivity; 10–15 s entry target.

## Decision
Service worker + IndexedDB queue for quick entries/attendance with idempotency keys; server authoritative.

## Consequences
No native app needed initially; conflict handling required for attendance.

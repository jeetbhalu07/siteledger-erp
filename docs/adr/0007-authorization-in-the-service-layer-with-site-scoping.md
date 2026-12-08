# ADR-0007: Authorization in the service layer with site scoping

- **Status:** Accepted
- **Date:** 2026-12-08

## Context
Supervisors must only see their sites; UI checks are not enough.

## Decision
defineAction wrapper: session → Zod → authorize(permission, siteId) → tx → audit; scopedWhere() in every query.

## Consequences
Every action is testable in an authz matrix.

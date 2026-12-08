# ADR-0009: Effective-dated PolicySetting; hard policies lock after first posting

- **Status:** Accepted
- **Date:** 2026-12-08

## Context
Owner instruction: do not hardcode unconfirmed assumptions; history must not change when a policy changes.

## Decision
PolicySetting(key, value, effectiveFrom, lockedAt) validated by a Zod registry; legal structure, GST mode, revenue policy are 'hard'.

## Consequences
Policies are explicit and auditable; changing a hard policy is an FY-boundary accountant procedure.

# ADR-0015: Repository documentation as project memory

- **Status:** Accepted
- **Date:** 2026-12-08

## Context
claude-mem plugin unavailable; continuity must not depend on it.

## Decision
CLAUDE.md (permanent rules), docs/PROGRESS.md (tracker), docs/HANDOVER.md (session state), ADRs, frequent descriptive git commits.

## Consequences
Every session must read and update these files.

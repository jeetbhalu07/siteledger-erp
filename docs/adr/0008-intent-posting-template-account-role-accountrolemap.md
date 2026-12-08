# ADR-0008: Intent → posting template → account role → AccountRoleMap

- **Status:** Accepted
- **Date:** 2026-12-08

## Context
Users must not need accounting knowledge; owner treatment varies by legal structure; no hardcoded account codes.

## Decision
UI captures intents. Versioned templates in code build lines using roles; roles resolve to accounts via AccountRoleMap seeded from the legal-structure CoA template.

## Consequences
Legal-structure logic is centralised; templates are exhaustively tested; templateVersion is stored on each entry.

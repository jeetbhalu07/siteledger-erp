# ADR-0010: Separate owner personal books

- **Status:** Accepted
- **Date:** 2026-12-08

## Context
Owner wants every rupee tracked, including personal, without polluting business books.

## Decision
Book(kind BUSINESS | OWNER_PERSONAL). Owner-paid business expenses create linked entries in both books. Report engine requires a book filter; DB trigger enforces book consistency.

## Consequences
Complete owner view; strict isolation; slightly more complex owner transactions.

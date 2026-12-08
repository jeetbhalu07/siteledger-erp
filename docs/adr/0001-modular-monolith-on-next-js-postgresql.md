# ADR-0001: Modular monolith on Next.js + PostgreSQL

- **Status:** Accepted
- **Date:** 2026-12-08

## Context
One business, tens of users, strong need for cross-module transactional consistency (every business document posts to the ledger).

## Decision
Single Next.js (App Router) app with module boundaries enforced by eslint-plugin-boundaries; one PostgreSQL 16 database; pg-boss for jobs.

## Consequences
Simple ops and atomic postings. Modules must stay disciplined; extraction later is possible but not planned.

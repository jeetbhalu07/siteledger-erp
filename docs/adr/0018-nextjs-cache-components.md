# ADR-0018: Next.js 16 Cache Components and partial prerendering

- **Status:** Accepted
- **Date:** 2026-12-08

## Context
Next.js 16 with `cacheComponents` prerenders static shells; any runtime read (cookies, headers, DB, random values) must happen inside Suspense or after `connection()`.

## Decision
- Layouts render a static shell; per-request data loads inside Suspense boundaries.
- `getCurrentSession` calls `await connection()` first, so no request-specific code runs during prerendering (fixes the `crypto.getRandomValues` prerender error).
- No route uses `export const dynamic`.

## Consequences
- Fast first paint (static shells), but every new page must keep runtime reads inside Suspense.
- A nonce-based CSP is not possible with prerendered shells (ADR-0019).

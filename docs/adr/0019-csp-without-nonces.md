# ADR-0019: Content Security Policy without nonces

- **Status:** Accepted
- **Date:** 2026-12-08

## Context
Nonce-based CSP requires every response to be rendered per request, which defeats prerendered shells (ADR-0018). Next.js inline bootstrap scripts need to run.

## Decision
- CSP: `default-src 'self'; script-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'` (+ `unsafe-eval` in dev only).
- XSS is prevented primarily by construction: React escaping, ESLint ban on `dangerouslySetInnerHTML`, no user HTML, files served with a sandbox CSP.

## Consequences
- Recorded as audit finding F-02 (Medium, accepted). Revisit when Next.js supports script hashes for PPR shells.

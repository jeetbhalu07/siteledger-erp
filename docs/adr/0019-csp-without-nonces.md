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

## Update 2026-12-09 — hardening within the same constraint
Evaluated before the first push:
- **Nonces:** still rejected. A nonce must differ per response, so every page would have to render dynamically, which removes the prerendered shells (ADR-0018).
- **Hashes / `'strict-dynamic'`:** not possible. Next.js streams per-request inline RSC payload scripts (`self.__next_f.push(…)`) whose contents vary, so no fixed hash list can cover them, and `'strict-dynamic'` needs a nonce or hash to start from.
- **Trusted Types (`require-trusted-types-for 'script'`):** not adopted; the Next.js/React runtime does not ship a Trusted Types policy, so it would break the app.
- **Adopted** (verified by the full E2E suite, with no CSP violations reported):
  `script-src-attr 'none'` (inline event-handler attributes can never run), `frame-src 'none'`, `worker-src 'self'`, `manifest-src 'self'`.
- **Regression tests:** `tests/e2e/xss.spec.ts` asserts the header directives and that an injected `onerror` handler is blocked by the browser.

Remaining limitation: an injected inline `<script>` element would still be permitted by the CSP. This is mitigated by React escaping, the lint ban on `dangerouslySetInnerHTML`, the stored-payload E2E test, and the escaped RSC payload (`<`).

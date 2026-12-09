# ADR-0017: Credentials sign-in with database-backed sessions and a two-step challenge

- **Status:** Accepted
- **Date:** 2026-12-08

## Context
Contractor staff sign in with email + password; privileged roles need TOTP 2FA. Sessions must be revocable immediately (password change, deactivation, admin reset).

## Decision
- Auth.js v5 Credentials provider. Step 1 (`startLogin`) checks the password, rate limits and lockout and issues a short-lived single-use challenge; step 2 (`completeLogin`) checks TOTP or a recovery code and creates a `Session` row.
- The Auth.js cookie (JWT strategy) carries only the session id; `getCurrentSession` validates the row on every request (revoked, idle 12 h, absolute 7 d, user active).
- Argon2id (m=64 MiB, t=3, p=1). TOTP steps and recovery codes are spent with compare-and-set (audit finding F-01).
- Step-up: sensitive actions require a password (+ TOTP) confirmation within 10 minutes.

## Consequences
- Sessions can be listed and revoked by the user; admins' actions revoke sessions.
- Each request costs one indexed session lookup (acceptable at this scale).
- Tested by `auth.test.ts`, `session.test.ts`, the authz matrix and E2E.

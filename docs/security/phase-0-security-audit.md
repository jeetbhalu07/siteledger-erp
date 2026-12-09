# Phase 0 security audit

Date: 2026-12-08 · **Updated 2026-12-09** (pre-push review: F-03, F-05, F-07 and the dependency advisory fixed; F-02 narrowed; F-04, F-06 deferred with reasons — see §Pre-push review) · Scope: Phase 0 foundation (auth, RBAC, tenancy, audit, files, jobs, ops, containers) ·
Branch `phase-0/foundation` · Method: code review + automated tests + full-stack smoke test of the production containers.

**Evidence key.** `T:` automated test (file › test name) · `S:` production-stack smoke test of 2026-12-08
(Postgres + migrator + app + worker + Nginx TLS, built with BuildKit) · `R:` code/config review only (no automated test) ·
`D:` restore drill of 2026-12-08.

## Summary

| Severity | Open | Fixed during audit |
|---|---|---|
| Critical | 0 | 0 |
| High | 0 | 0 |
| Medium | 1 (F-02, narrowed) | 2 (F-01 replay race; F-03 XSS test added) |
| Low | 2 (F-04, F-06 — deferred to pre-go-live, reasons below) | 4 (F-05, F-07, F-09, F-10) + F-08 mitigated |
| Accepted dependency advisory | 0 | 1 (GHSA-7589-6fvf-x4pw — patched `effect` via npm override) |

## Findings

| ID | Sev. | Finding | Status / remediation |
|---|---|---|---|
| F-01 | Medium | **TOTP and recovery-code replay race.** `completeLogin` and step-up read `totpLastStep` / recovery hashes and wrote them back unconditionally, so concurrent sign-ins (each with the right password) could spend the same code more than once. Reproduced: 4 of 4 concurrent sign-ins succeeded with one code. | **Fixed**: compare-and-set update (`updateMany … where totpLastStep = old and recoveryCodeHashes = old`). T: `auth.test.ts › accepts a TOTP code or recovery code only once even for concurrent sign-ins` (fails on the old code, passes now). |
| F-02 | Medium | **CSP allows `'unsafe-inline'` scripts.** Required by Next.js inline bootstrap with prerendered static shells (Cache Components); nonces would force fully dynamic rendering (ADR-0019). Impact: CSP is not a second line of defence against injected inline script. | **Open (accepted, narrowed 2026-12-09).** Added `script-src-attr 'none'` (inline event-handler attributes such as `onerror=` can no longer run even if markup were injected), `frame-src 'none'`, `worker-src 'self'`, `manifest-src 'self'`. T: `xss.spec.ts › the CSP blocks inline event handlers even if markup were injected`. What remains open: an injected inline `<script>` *element* would still be allowed. Mitigations: React escaping, ESLint bans `dangerouslySetInnerHTML`, no user HTML rendering, `script-src 'self'` blocks external script hosts, `object-src 'none'`, `frame-ancestors 'none'`. Revisit when Next.js supports hashes for PPR shells. |
| F-03 | Medium | **No dynamic XSS test.** XSS safety rests on construction (React escaping, lint ban, sandboxed file responses), not on an automated payload test. | **Fixed 2026-12-09.** T: `xss.spec.ts › hostile names render as text and never execute` — `<script>`, `<img onerror>`, `<svg onload>` and attribute-breakout payloads stored as organisation and user names (seed) and typed through the create-user form; checked on dashboard, sidebar, users table + mobile cards, user details, command palette, temporary-password dialog, toast, audit log: text visible literally, `window.__xss` never set, no injected handler attributes or scripts in the DOM, no dialogs, no CSP violations. |
| F-04 | Low | Recovery codes are stored as **unsalted SHA-256**. Codes have ~50 bits of entropy and are single-use, so offline cracking after a database theft is expensive but not impossible. | **Deferred to pre-go-live (Phase 8 hardening), justified.** Switching to HMAC-SHA-256 is one-way (stored SHA-256 values cannot be converted, so users must regenerate codes) and the HMAC key must take part in key rotation (F-06), so both are designed together. Exposure until then: needs a database theft, codes are random ~50-bit and single-use, and the same theft already exposes more (encrypted TOTP secrets aside). No production users exist. |
| F-05 | Low | `audit_verify(chain_key)` is executable by the app role for any chain key. It returns only counts/OK, no data. | **Fixed 2026-12-09** (migration `20261209090000_audit_verify_scope`): inside a tenant context only that tenant's chain can be verified (SQLSTATE 42501 otherwise); without a tenant context (nightly worker, `verify-db`) all chains remain verifiable. T: `audit.test.ts › lets a tenant verify only its own chain; the system job still verifies all (F-05)`. |
| F-06 | Low | Encryption key rotation (`ENCRYPTION_KEY`) is not implemented; ciphertexts carry no key id. | **Deferred to pre-go-live (Phase 8), justified.** Needs a key-id format change for every ciphertext (files, TOTP secrets) plus a re-encryption job — not a small reversible fix. Documented in the deployment runbook's go-live list; the key is kept in the owner's password manager. |
| F-07 | Low | Forged-Origin server-action requests are rejected by Next.js with HTTP **500** (not 403), which pollutes error logs. | **Fixed 2026-12-09**: `src/proxy.ts` answers cross-site server-action POSTs (Origin host ≠ forwarded host/host, or unparsable Origin) with **403** before Next.js; requests without Origin are left to Next.js. T: `security.spec.ts › cross-origin server-action requests are refused with 403`. |
| F-08 | Low | Local image builds could run in another project's Docker VM and exhaust the host disk (incident 2026-12-08). | Mitigated: `scripts/docker-build.sh` refuses non-SiteLedger contexts and < 20 GB free (T: `isolation.test.ts`). |
| F-09 | Low | Nginx forwarded `Host` without the port, so server-action Origin checks failed behind non-443 ports. | **Fixed** (`proxy_set_header Host $http_host`). S: sign-in through Nginx on :8443 succeeds. |
| F-10 | Low | Login rate limit in Nginx also counted page loads (shared site-office IPs could be locked out). | **Fixed**: POST-only key. S: 25 GETs → all 200; POSTs → 429 after burst. |

## Control-by-control verification

| Control | Result | Evidence |
|---|---|---|
| Authentication (email + password, generic errors) | Pass | T: `auth.test.ts › signs in with email + password…`, `› rejects wrong passwords and unknown emails with the same answer`; E2E `wrong password shows a generic error`; dummy-hash timing equalisation R: `password.ts` |
| Account lockout and login rate limits | Pass | T: `› locks the account after repeated failures, even for the right password`, `› rate-limits by IP address`, `rate-limit-jobs.test.ts › allows up to the limit…`; S: Nginx 429 after burst |
| Password hashing | Pass | Argon2id m=64 MiB, t=3, p=1 (R: `password.ts`); T: `security.test.ts › hashes with Argon2id and verifies`; password rules T: `lib.test.ts › enforces password rules` |
| Forced first-run setup (password change + 2FA) | Pass | T: `authz-matrix.test.ts › blocks everything except account setup until…`; E2E `first sign-in: change password, enrol 2FA, save recovery codes` |
| Two-factor authentication (TOTP) | Pass | T: RFC 4226/6238 vectors, `› accepts ±1 step, rejects replays and malformed codes`, `auth.test.ts › requires a valid, unused TOTP code when 2FA is on`; E2E admin journey signs in with an independently computed TOTP |
| TOTP replay protection | Pass (after F-01 fix) | T: sequential replay test + concurrent replay test |
| Recovery codes | Pass (F-04 deferred) | T: `› accepts each recovery code exactly once` + concurrent test; hashed at rest R |
| Privileged roles require 2FA | Pass | T: `authz-i18n.test.ts › built-in roles only use registered permissions; privileged roles require 2FA` |
| Session security | Pass | DB-backed session checked on every request; idle 12 h / absolute 7 d (configurable). T: `session.test.ts` (live, revoked, idle, expired, deactivated user). Cookie: S: `__Secure-authjs.session-token`, `Secure`, `HttpOnly`, `SameSite=Lax` over HTTPS. Revocation on password change / admin reset / deactivation R: `account/actions.ts`, `users/actions.ts` |
| Step-up (sensitive actions) | Pass | T: `authz-matrix.test.ts › requires a recent password confirmation for sensitive actions`, `authz-i18n.test.ts › step-up is valid for 10 minutes`; E2E admin journey |
| Authorization (server-side, per action) | Pass | T: `authz-matrix.test.ts` — 10 actions × 6 roles, unauthenticated, validation, last Super Admin; E2E `read-only user sees no settings and cannot open them directly`; T: `› every settings page is protected by a registered permission` |
| Organization isolation (services) | Pass | T: `authz-matrix.test.ts › cannot act on another organization's records even with a valid id`; `isolation.test.ts › hides other organizations' people and files from services`; E2E admin journey opens another org's member id → not found |
| PostgreSQL row-level security | Pass | T: `isolation.test.ts › returns only the current organization's rows`, `› returns nothing without a tenant context`, `› refuses writes into another organization`, `› blocks cross-organization links even when ids are known`; `verify-db` check "row-level security on tenant tables (10 tables)" (D, dev DB) |
| Privileged database roles | Pass | App role: DML only, NOBYPASSRLS. T: `isolation.test.ts › cannot change schema`, `› cannot modify or delete audit records, nor insert them directly`, `› can only read the migration history`; `verify-db` (D) |
| Audit log integrity | Pass | Hash chain per org, append-only via `audit_append`, UPDATE/DELETE trigger. T: `audit.test.ts` (chain verification, secret redaction, tamper detection by DB owner, trigger blocks owner updates); nightly verify job T: `› verifies all audit chains and records the run`; D: 3 chains / 13 records intact after restore |
| CSRF / Origin validation | Pass | Server actions: proxy 403 for cross-site Origin (T: `security.spec.ts`) + Next.js Origin/Host check (S: forged Origin rejected). Upload route: explicit same-origin check R: `security/origin.ts`, S: unauthenticated upload → 401. Auth.js CSRF token on its routes R |
| Content Security Policy | Partial (F-02) | S: CSP + `X-Frame-Options: DENY` + `nosniff` + HSTS present on responses. Inline event handlers blocked (`script-src-attr 'none'`, T: `xss.spec.ts`); `'unsafe-inline'` remains for `<script>` elements |
| XSS prevention | Pass (T: `xss.spec.ts`, 2 tests) | React escaping; lint rule bans `dangerouslySetInnerHTML` (R: `eslint.config.mjs`); files served with `Content-Security-Policy: default-src 'none'; sandbox` and `nosniff` (R: `api/files/[id]/route.ts`) |
| Secure file uploads | Pass | Magic-byte sniffing, per-purpose types and size, permission per purpose, AES-256-GCM at rest bound to org/file, integrity check on read, org-prefixed keys. T: `files.test.ts` (6 tests), `lib.test.ts › recognises real file signatures only`; S: 5 MB body → 413 at Nginx |
| Rate limiting | Pass | App: per-email, per-IP login; password checks 10/15 min; uploads 60/10 min (T as above). Edge: Nginx per-IP general / auth (POST) / upload zones (S) |
| Input validation | Pass | Shared Zod schemas, server re-validates. T: `authz-matrix.test.ts › validates input on the server` |
| Secret management | Pass | `.env*` git-ignored; `.dockerignore` excludes env/secrets; env validated at start; `next build` copies `.env` into `.next/standalone` → removed by the build script (verified: 0 `.env` files after build). gitleaks: full history (all commits) no leaks; working tree findings only in ignored files (`.env`, `.secrets/`, `.next/`). Pre-commit gitleaks hook active. Images build without secrets (lazy DB client, S) |
| Backup encryption | Pass | `age` public-key encryption, streamed (no plaintext dump on disk), SHA-256 manifests; private key not needed on the server. D: backup → drop DB and files → restore → verify-db → E2E sign-in, admin and read-only journeys pass |
| Docker container hardening | Pass | Non-root (`node`), read-only root FS, `cap_drop: ALL`, `no-new-privileges`, memory limits, DB on internal network only, only Nginx publishes ports. S: `id -un` = node (app, worker); `touch /app/x` → read-only FS; DB port not published |
| Dependency vulnerabilities | Pass with 1 accepted advisory | See below. Trivy image scan configured in CI but **not yet run** (no remote) |
| Infrastructure isolation | Pass | T: `isolation.test.ts` (DB-name guard, local-host guard, destructive confirmation, Docker-context refusal) |

## Dependency vulnerabilities

`npm audit` (2026-12-09): **0 vulnerabilities** (all severities, production and development dependencies).

- Previously: **GHSA-7589-6fvf-x4pw** (high) — ReDoS in `effect` ≤ 3.22.0, path `prisma@7.10.1 → @prisma/config → effect@3.20.0`
  (counted 3 times by npm: `prisma`, `@prisma/config`, `effect`). Only the Prisma CLI config loader used it, never user input.
- **Fixed 2026-12-09** with a scoped npm override in `package.json` — `"overrides": { "@prisma/config": { "effect": "3.22.6" } }` —
  a patched release on the same major version (npm's own suggestion was a breaking downgrade to Prisma 6, rejected).
  Verified: `prisma validate`, `prisma generate`, `migrate deploy` (test reset + dev), `verify-db`, all test suites. Reversible by deleting the override.
  Remove it once `@prisma/config` itself depends on `effect` ≥ 3.22.1.
- `security/audit-allowlist.json` is now empty; the allowlist mechanism stays (`npm run audit:check` fails CI on any high/critical
  production advisory not listed, or listed after its expiry).

## Pre-push review (2026-12-09)

- **Full-history secret scan:** gitleaks over all commits on all branches — no leaks. No `.env`, key, certificate, backup or dump
  file was ever committed; every historical `.env.example` value is a placeholder. The 1,014 key-shaped base64 strings are
  `package-lock.json` integrity hashes; the only phone number is a test dummy. Commit metadata contains the author's git e-mail.
- **Historical screenshots.** Commits `38569bb`, `4237c69`, `9ea3fd1` contain unmasked `setup-2fa-360.png` (TOTP setup key + QR of
  the E2E "newcomer" test user) and `users-temp-password-1280.png` (temporary password of an E2E-created "Ramesh Solanki …" user).
  Masking started in `b5cda6c`; recovery codes were only ever committed masked; `login-2fa-360.png` and `security-360.png` contain no secrets.
  **Assessment: not reusable.** These were throwaway accounts in `siteledger_test`, generated with random passwords and TOTP secrets by
  `tests/e2e/seed-e2e.ts` on every run. The test database is dropped and recreated on every E2E and integration run: on 2026-12-08 it
  had been recreated at 14:17 IST (after the last unmasked commit, 13:51 IST) and holds no account with any of those names; it has been
  recreated many times since. The development database contains none of these users. No production system exists. Therefore no history
  rewrite was proposed; the files remain in history as inert images.

## Not verified (honest gaps)

- GitHub Actions results: see `docs/PHASE-0-COMPLETION-REPORT.md` (CI section).
- No external penetration test; no TLS configuration scan against a real certificate (smoke test used a self-signed cert).
- S3 storage driver is implemented but untested against a real S3 service (local driver only).
- Encryption key rotation (F-06) and backup off-site retention are documented, not implemented.

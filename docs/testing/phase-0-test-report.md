# Phase 0 test verification report — 2026-12-08, updated 2026-12-09 (GitHub Actions)

Machine: MacBook Pro M2, 8 GB RAM, macOS (Darwin 25.6), Node 22.23.2, PostgreSQL 16 (Homebrew, native).
Branch `phase-0/foundation`. Local numbers are from 2026-12-09; the same suites ran green in GitHub Actions
(`ubuntu-latest`, PostgreSQL 16 service), see `docs/PHASE-0-COMPLETION-REPORT.md` §16 for the run URL and commit.

## Results

| Suite | Command | Result | Duration |
|---|---|---|---|
| ESLint (incl. money/XSS guard rules) | `npm run lint` | pass, 0 warnings | — |
| TypeScript strict (+ `noUncheckedIndexedAccess`) | `npm run typecheck` | pass | — |
| Unit | `npm test` | **30 / 30 pass** (4 files) | 0.6 s |
| Integration (real Postgres, `siteledger_test`) | `npm run test:integration` | **108 / 108 pass** (7 files; each file also passes alone) | 12.5 s |
| Browser E2E (production build, installed Chrome) | `npm run test:e2e` | **10 / 10 pass** (journeys, 100-capture UI matrix, XSS ×2, cross-site action) | 2.1 min (CI 3.0 min) |
| Production build | `npm run build` | pass, no secrets required | 14.4 s, 760 MB peak RSS |
| Database structure | `npm run verify:db` / restore test | pass | — |
| Shell scripts | `shellcheck -S warning` | pass | — |
| CI workflow syntax | `actionlint` | pass | — |
| Container images | BuildKit build of app, worker, tools (CI) | pass — 352 MB / 249 MB / 2.79 GB | ~3 min |
| Container scan | Trivy HIGH/CRITICAL (CI) | **0 / 0 / 0** | — |
| Full production stack | `scripts/smoke-stack.sh` (CI, the scanned images) | **18 / 18 checks pass** (local Chrome sign-in through Nginx verified 2026-12-08) | — |
| Backup → destroy → restore | drill | pass (see backup runbook §3) | — |
| Secret scan | gitleaks 8.30.1, full history of all refs (local + CI) | no leaks | — |
| Dependency audit | `npm audit` / `npm run audit:check` | **0 vulnerabilities**, no accepted exceptions | — |
| GitHub Actions | `.github/workflows/ci.yml` | **green** — secrets-scan, verify, images | ~10 min |

## Integration suites

| File | Tests | Covers |
|---|---|---|
| `auth.test.ts` | 10 | sign-in, generic errors, lockout, IP rate limit, no-org users, TOTP, replay (sequential + concurrent), recovery codes, challenge expiry, audit without secrets |
| `session.test.ts` | 4 | live / revoked / idle / expired sessions, deactivated users |
| `isolation.test.ts` | 9 | RLS reads/writes, no-context reads, cross-org links, per-org audit, service-level isolation, app-role privileges |
| `authz-matrix.test.ts` | 68 | 10 actions × 6 roles, unauthenticated, step-up, setup gate, validation, cross-org ids, user creation, duplicate mobile, last Super Admin |
| `audit.test.ts` | 6 | hash chain, tenant-scoped verification (F-05), secret redaction, tamper detection by owner, trigger blocks changes, timestamps |
| `files.test.ts` | 6 | encryption round trip, content sniffing, limits, permissions, integrity, org prefixes |
| `rate-limit-jobs.test.ts` | 5 | rate-limit windows, audit-verify and cleanup jobs, UTC sessions, health |

## E2E journeys (`tests/e2e/`)

1. Unauthenticated visitors → sign-in; file/API routes refuse (401/403); health OK.
2. Wrong password → generic error.
3. First sign-in: forced password change, 2FA enrolment with an independent TOTP implementation, recovery codes.
4. Admin: 2FA sign-in, dashboard, command palette, users list, create user with step-up, temporary password, user details, roles matrix, audit log (simple vs advanced), system status, organisation settings, account security, other org's record → not found, Gujarati, dark theme, sign-out.
5. Read-only user: no settings entries; direct URLs refused.
6–7. UI matrix (`screens.spec.ts`): 100 screenshots, overflow/heading/lang/accessible-name checks → no issues (`docs/ui-review-phase-0.md`).
8. `security.spec.ts`: cross-site server-action POST (forged or `null` Origin) → 403; same-origin passes the proxy.
9–10. `xss.spec.ts`: stored and form-typed `<script>`/`<img onerror>`/`<svg onload>` payloads render as text on every screen, never execute,
   no CSP violations; injected inline event handler blocked by `script-src-attr 'none'`.

## Container images

Built, Trivy-scanned and smoke-tested by CI on every push since 2026-12-09 (no local Docker builds: low disk, isolation rules).

## Performance (native production server, this machine, 2026-12-08)

| Measurement | Value | Conditions |
|---|---|---|
| TTFB `/en/login`, `/gu/login` (static shell) | median 2–3 ms, max 8 ms | `next start`, localhost, 6 requests each, warm |
| TTFB `/api/health` (DB + storage + jobs checks) | median 2 ms | same |
| App server memory | 246 MB RSS | idle after the requests above |
| Worker memory | ~125 MB RSS (tsx dev runner); 34 MB in container (bundle) | idle |
| Production stack memory (containers) | app 79 MB, worker 34 MB, Postgres 39 MB, Nginx 4 MB | smoke test, idle after checks |
| Build | 14.4 s wall, 760 MB peak RSS | `npm run build`, cold `.next` |
| Signed-in page loads | not measured separately; the 100-capture E2E matrix incl. navigation ran in ~60 s | production build, Chrome |

Not measured: behaviour on a real phone or a slow mobile network, concurrent-user load.

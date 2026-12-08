# Phase 0 test verification report — 2026-12-08

Machine: MacBook Pro M2, 8 GB RAM, macOS (Darwin 25.6), Node 22.23.2, PostgreSQL 16 (Homebrew, native).
Branch `phase-0/foundation`. All numbers below are from runs on this date.

## Results

| Suite | Command | Result | Duration |
|---|---|---|---|
| ESLint (incl. money/XSS guard rules) | `npm run lint` | pass, 0 warnings | — |
| TypeScript strict (+ `noUncheckedIndexedAccess`) | `npm run typecheck` | pass | — |
| Unit | `npm test` | **30 / 30 pass** (4 files) | 0.6 s |
| Integration (real Postgres, `siteledger_test`) | `npm run test:integration` | **107 / 107 pass** (7 files; each file also passes alone) | 12.5 s |
| Browser E2E (production build, installed Chrome) | `npm run test:e2e` | **7 / 7 pass** (journeys + 100-capture UI matrix) | 1.7 min |
| Production build | `npm run build` | pass, no secrets required | 14.4 s, 760 MB peak RSS |
| Database structure | `npm run verify:db` / restore test | pass | — |
| Shell scripts | `shellcheck -S warning` | pass | — |
| CI workflow syntax | `actionlint` | pass | — |
| Container images | BuildKit build of app, worker, tools | pass (verified 2026-12-08 13:30–13:50 IST, before the later fixes listed below) | app 183 s, worker 169 s |
| Full production stack | smoke test (Postgres, migrator, app, worker, Nginx TLS) | **15 / 15 checks pass** + Chrome sign-in through Nginx | — |
| Backup → destroy → restore | drill | pass (see backup runbook §3) | — |
| Secret scan | gitleaks (history + tree) | no leaks in tracked files | — |
| Dependency audit | `npm run audit:check` | pass (1 accepted advisory, expires 2027-03-31) | — |
| GitHub Actions | `.github/workflows/ci.yml` | **not run** — no remote repository | — |

## Integration suites

| File | Tests | Covers |
|---|---|---|
| `auth.test.ts` | 10 | sign-in, generic errors, lockout, IP rate limit, no-org users, TOTP, replay (sequential + concurrent), recovery codes, challenge expiry, audit without secrets |
| `session.test.ts` | 4 | live / revoked / idle / expired sessions, deactivated users |
| `isolation.test.ts` | 9 | RLS reads/writes, no-context reads, cross-org links, per-org audit, service-level isolation, app-role privileges |
| `authz-matrix.test.ts` | 68 | 10 actions × 6 roles, unauthenticated, step-up, setup gate, validation, cross-org ids, user creation, duplicate mobile, last Super Admin |
| `audit.test.ts` | 5 | hash chain, secret redaction, tamper detection by owner, trigger blocks changes, timestamps |
| `files.test.ts` | 6 | encryption round trip, content sniffing, limits, permissions, integrity, org prefixes |
| `rate-limit-jobs.test.ts` | 5 | rate-limit windows, audit-verify and cleanup jobs, UTC sessions, health |

## E2E journeys (`tests/e2e/`)

1. Unauthenticated visitors → sign-in; file/API routes refuse (401/403); health OK.
2. Wrong password → generic error.
3. First sign-in: forced password change, 2FA enrolment with an independent TOTP implementation, recovery codes.
4. Admin: 2FA sign-in, dashboard, command palette, users list, create user with step-up, temporary password, user details, roles matrix, audit log (simple vs advanced), system status, organisation settings, account security, other org's record → not found, Gujarati, dark theme, sign-out.
5. Read-only user: no settings entries; direct URLs refused.
6–7. UI matrix (`screens.spec.ts`): 100 screenshots, overflow/heading/lang/accessible-name checks → no issues (`docs/ui-review-phase-0.md`).

## Changes after the container build

The images were built and smoke-tested before these later changes: isolation guards, TOTP compare-and-set, UI layout fixes,
`h1` additions, the dev-worker `.env` fix and `SERVICE_NAME` in the worker image. All of them are covered by the
native test suites above; **the container images have not been rebuilt since**, and CI (which rebuilds and smoke-tests them)
has not run. Treat the image build as verified for the earlier commit `9ea3fd1` only.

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

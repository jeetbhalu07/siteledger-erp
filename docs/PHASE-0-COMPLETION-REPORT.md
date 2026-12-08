# Phase 0 — Foundation: completion report

Date: 2026-12-08 · Branch: `phase-0/foundation` (not merged, not pushed) · Status: **complete, awaiting owner review and approval**.
Phase 1 has **not** been started. No accounting, GST, labour or other business logic exists.

**Status labels.**
- **Verified**: implemented and proven by tests or a drill, with the evidence cited.
- **Implemented**: built, but not proven end-to-end.
- **Unverified**: built, but its check has not run.
- **Blocked**: waits on something outside this repository.
- **Deferred**: intentionally moved to a later phase, with the reason given.

---

## 1. Status of the 17 Phase 0 tasks (doc 13 §4)

| # | Task | Status | Notes |
|---|---|---|---|
| 0.1 | Scaffold, TS strict, ESLint, Prettier, aliases | **Verified** | ESLint bans `parseFloat`, `toFixed` (outside `lib/money.ts`), `dangerouslySetInnerHTML`. *Deferred:* module-boundary lint plugin (only foundation modules exist; add with the first Phase 1 module). |
| 0.2 | Tailwind v4 + shadcn, tokens, fonts | **Verified** | Light/dark, Inter + Noto Sans Gujarati. *Deferred:* `/dev/ui` gallery — replaced by the 100-screenshot UI matrix. |
| 0.3 | next-intl en/gu + vocabulary scan | **Verified** | Key parity, placeholder and simple-mode vocabulary tests. *Deviation:* one message file per locale with namespaces instead of `simple.json`/`advanced.json`. |
| 0.4 | Docker dev services | **Superseded** | Native PostgreSQL for development by owner instruction (ADR-0022). |
| 0.5 | Prisma, transactions, decimal/date utilities | **Verified** | Unit tests: INR formatting, exact decimals, IST day, FY/quarter. |
| 0.6 | Core schema + grants | **Verified** | 16 models, 4 migrations, RLS on 10 tenant tables. *Naming:* Company → `Organization`, BackupRun → `OpsRun`. *Deferred:* `NumberSequence` (first numbered document is in Phase 1). |
| 0.7 | Auth.js, Argon2id, 2FA, step-up | **Verified** | `auth.test.ts`, `session.test.ts`, E2E. |
| 0.8 | Permissions, roles, authorize, `defineAction` | **Verified** | Authz matrix: 68 tests. |
| 0.9 | Audit service, viewer, chain verification | **Verified** | Tamper test, nightly job, restore drill. |
| 0.10 | App shell, modes, theme | **Verified** | Screenshots at 360/390/768/1280/1440. |
| 0.11 | Settings: users, roles, site access, policy viewer | **Verified**, except the policy viewer | Users (create, deactivate, reset password, roles, site access), roles matrix, organization, audit, system status. *Deferred:* policy registry viewer — no policies exist before Phase 1, and an empty screen would be placeholder UI. |
| 0.12 | File storage | **Verified** | *Deviation:* encrypted uploads through the app instead of presigned MinIO (ADR-0020). *Deferred:* client-side image compression (first photo upload is Phase 2). |
| 0.13 | Worker + `/api/health` | **Verified** | Health reports database, storage and jobs. |
| 0.14 | Backup/restore (dev) | **Verified** | Backup → destroy → restore → E2E drill passed. |
| 0.15 | Dockerfile, prod compose, Nginx | **Verified at `9ea3fd1`** | Full-stack smoke test passed. Images not rebuilt after later commits (see §16). |
| 0.16 | CI + gitleaks | **gitleaks Verified; CI Implemented / Unverified** | Pre-commit gitleaks is active. The workflow passes actionlint but has never run — **blocked: no GitHub remote** (needs your approval). |
| 0.17 | Seed (roles, Super Admin from env) | **Verified** | A fresh admin is forced to change the password and enrol 2FA (E2E). |

## 2. Implemented functionality

- **Sign-in:** email + password, then TOTP or a recovery code. Includes lockout, rate limits and generic error messages.
- **Forced first-run setup:** password change, 2FA enrolment, recovery codes.
- **Account security page:** change password, 2FA on/off (blocked for roles that require it), regenerate recovery codes, list and revoke signed-in devices.
- **Organizations:** strict isolation and an organization switcher. Organization settings: names in English and Gujarati, logo upload.
- **Users:** list and search, create with a temporary password (shown once), details, roles, site access, deactivate, reset password.
  - Sensitive actions require re-confirming the password (step-up).
  - The last active Super Admin can't be removed.
- **Roles:** roles and permissions matrix (6 built-in roles).
- **Audit log:** filters, verify-chain button, Advanced mode only.
- **System status:** component health, database version, recent operations.
- **App shell and interface:**
  - collapsible desktop sidebar; mobile bottom navigation with quick-action sheet;
  - command palette (⌘K) with page and people search; breadcrumbs;
  - skeletons, empty and error states, confirmation dialogs, toasts;
  - light/dark/system theme, English/Gujarati, Simple/Advanced mode.
- **Background jobs:** nightly audit-chain verification (02:30 IST) and cleanup (03:00 IST).
- **Operations:** encrypted backup, restore and verify scripts; database structure verifier; production Docker stack with Nginx.

## 3. Architecture summary

| Area | Design |
|---|---|
| Application | Modular monolith: Next.js 16 App Router with Cache Components (ADR-0001, ADR-0018) |
| Writes | Server actions via `defineAction`: session → setup gate → Zod → permission + site scope → step-up → transaction with tenant context → audit |
| Database | PostgreSQL 16 through Prisma 7 + `pg` adapter. Two roles: owner (DDL) and app (DML, RLS-bound). UTC sessions (ADR-0021) |
| Jobs | pg-boss in a separate worker process (single-file bundle) |
| Files | Encrypted at rest (AES-256-GCM); local or S3 driver |
| Deployment | Docker Compose: Postgres, migrator, app, worker, Nginx (ADR-0023, ADR-0024) |
| ADRs | 0001–0026 (`docs/adr/`); 0016–0026 were added in Phase 0 |

## 4. Database schema summary

- **16 models:**
  - platform: `User`, `Session`, `LoginChallenge`, `RateLimitBucket`, `OpsRun`, `UserPreference`;
  - tenant: `Organization`, `Membership`, `Role`, `RolePermission`, `MembershipRole`, `Site`, `MembershipSite`, `PolicySetting`, `Attachment`, `AuditLog`.
- **4 migrations:** init, security (RLS, grants, audit chain functions and trigger), membership count function, UTC sessions.
- **No financial tables:** no chart of accounts, vouchers or postings, and no business configuration values. `Site` and `PolicySetting` exist but are empty.

## 5. Security architecture

Details: `docs/11-security-architecture.md`, ADRs 0016/0017/0019/0020/0024/0025, `docs/security/phase-0-security-audit.md`.

- **Passwords:** Argon2id.
- **Sessions:** database-backed; validated on every request; idle and absolute expiry.
- **2FA:** TOTP required for privileged roles; one-time recovery codes; replay protection (compare-and-set).
- **Step-up:** sensitive actions need password + TOTP within the last 10 minutes.
- **Isolation:** RLS plus service-level checks; the app's database role can't change schema or the audit log.
- **Audit:** append-only, hash-chained per organization.
- **CSRF and headers:** Origin checks; CSP, HSTS, `nosniff`, `frame-ancestors 'none'`.
- **Files:** type sniffing, size limits, encryption, integrity checks, sandboxed serving.
- **Rate limits:** in the app and at Nginx.
- **Secrets:** env validation, no secrets in builds, gitleaks.
- **Backups:** age public-key encryption.
- **Containers:** non-root, read-only filesystem, all capabilities dropped.

## 6. Application screenshots

- Journey screenshots (PNG): `docs/screenshots/phase-0/` — login, 2FA step, setup (password, 2FA, recovery codes), home, users, create user, temporary password, user details, roles, audit, system, organization, security, command palette, Gujarati, dark, read-only user.
- Review matrix (JPEG, 100 files): `docs/screenshots/phase-0/review/`, named `<screen>-<en|gu>-<light|dark>-<width>.jpg`.
  - Screens: login, dashboard, organization, users, user details, security, audit, system, command palette, mobile navigation.
  - Widths: 360, 390, 768, 1280, 1440.
- TOTP keys, QR codes and recovery codes are masked. All data shown is E2E test data; there are no financial figures.
- Review notes: `docs/ui-review-phase-0.md`.

## 7–10. Test and build results

Full report: `docs/testing/phase-0-test-report.md`.

| | Result |
|---|---|
| Unit | **30 / 30 pass** |
| Integration (real PostgreSQL) | **107 / 107 pass** |
| Browser (Playwright, production build) | **7 / 7 pass** (5 journeys + UI matrix with automatic overflow/heading/accessibility checks: 0 issues) |
| Lint / typecheck / shellcheck / actionlint | pass |
| Production build | pass; 14.4 s, 760 MB peak RSS; no secrets needed |

## 11. Docker image sizes (BuildKit, 2026-12-08, commit `9ea3fd1`)

| Image | Size | Notes |
|---|---|---|
| `app` | **348 MB** | Next.js standalone, node:22-alpine |
| `worker` | **245 MB** | single 7 MB bundle, no `node_modules` (was 1.63 GB) |
| `tools` (migrator) | 3.02 GB | full toolchain; one-shot only, never serves traffic |

## 12. Full-stack smoke test (2026-12-08, commit `9ea3fd1` + Nginx fixes)

- **Stack:** Postgres, migrator, app, worker, Nginx with self-signed TLS, under compose project `siteledger-smoke`.
- **Checks:**
  - migrator exit 0;
  - health returns database, storage and jobs OK;
  - HTTP → HTTPS 301; signed-out home → login 307;
  - HSTS and CSP headers present;
  - 5 MB upload → 413; unauthenticated upload → 401;
  - app and worker run as `node`; app filesystem is read-only;
  - database port not published;
  - sign-in POSTs get 429 after the burst; page loads stay 200;
  - real Chrome sign-in through Nginx reaches the setup page with a `__Secure-` `HttpOnly` `SameSite=Lax` cookie; a forged Origin is rejected.
- **Idle memory:** app 79 MB, worker 34 MB, Postgres 39 MB, Nginx 4 MB.
- **Fixes found by this test:** build-time secret dependency; worker image size; Nginx Host forwarding; login rate-limit scope.
- **Repeatable:** `scripts/smoke-stack.sh` (CI job `images`).

## 13. Backup and restore verification

| Drill | Result |
|---|---|
| Test DB: E2E → encrypted backup (DB + files) → `DROP DATABASE` + delete files → restore → `verify-db --storage` → E2E sign-in, admin and read-only journeys on the restored DB | **Pass** |
| Dev DB: `backup` → `backup:verify` (scratch restore + verify + drop) | **Pass** |
| Backup inside the production compose network | **Deferred** to Phase 8 (depends on hosting, C-7) |

## 14. Security findings

Source: `docs/security/phase-0-security-audit.md`. No critical or high findings.

**Fixed during the audit:**
- TOTP/recovery-code replay race (Medium, F-01). Reproduced with 4/4 concurrent sign-ins succeeding; after the fix 1/4. Covered by a regression test.
- Nginx Host forwarding (F-09).
- Login rate-limit scope (F-10).

**Open:**

| ID | Severity | Issue | Status / remediation |
|---|---|---|---|
| F-02 | Medium | CSP allows `'unsafe-inline'` scripts | Accepted (ADR-0019) |
| F-03 | Medium | No dynamic XSS payload test | Phase 1 test backlog |
| F-04 | Low | Recovery codes are unsalted SHA-256 | Open |
| F-05 | Low | `audit_verify` accepts any chain key (returns counts only) | Open |
| F-06 | Low | No encryption-key rotation | Open |
| F-07 | Low | Forged Origin returns 500 instead of 403 | Open (cosmetic) |

## 15. Dependency vulnerability findings

- `npm audit`: 3 high, all one advisory: **GHSA-7589-6fvf-x4pw** (ReDoS in `effect`, via `prisma` → `@prisma/config`).
- **Reachability:** only the Prisma CLI config loader uses it, at migrate/generate time. It is not in the app or worker images.
- **Why not fixed:** npm's suggested fix is a downgrade to Prisma 6.
- **Control:** accepted with an expiry date of 2027-03-31; `npm run audit:check` fails on anything else (ADR-0026).
- **Not run yet:** Trivy image scan (configured in CI).

## 16. CI/CD verification status

| Check | Configured in CI | Verified locally | Verified in CI |
|---|---|---|---|
| TypeScript, ESLint, shellcheck | ✅ | ✅ | ❌ not run |
| Unit / integration tests | ✅ (Postgres 16 service) | ✅ | ❌ |
| Database migrations + structure (`verify-db`) | ✅ | ✅ | ❌ |
| Playwright browser tests | ✅ | ✅ | ❌ |
| Production build | ✅ | ✅ | ❌ |
| Docker image builds (BuildKit) | ✅ | ✅ at `9ea3fd1` | ❌ |
| Container smoke test | ✅ (`scripts/smoke-stack.sh`) | ✅ manually at `9ea3fd1`; the script itself has not run | ❌ |
| Secret scanning (gitleaks) | ✅ | ✅ | ❌ |
| Dependency scanning (`audit:check`, Trivy) | ✅ | ✅ `audit:check` only | ❌ |

**Blocked:** there is no remote repository. Creating a **private** GitHub repository and pushing needs your approval (GitHub CLI is signed in on this machine). Until then the workflow is syntax-checked (actionlint) only.

## 17. Performance (this machine: M2, 8 GB RAM; native PostgreSQL; production server on localhost)

- **Time to first byte:** login pages 2–3 ms median (max 8 ms); `/api/health` 2 ms.
- **Memory:**
  - app server 246 MB RSS; dev worker ~125 MB (tsx);
  - containers: app 79 MB, worker 34 MB.
- **Build:** 14.4 s, 760 MB peak.
- **Not measured:** real phones, slow networks, concurrent load.

## 18. Known issues

1. **CI has never run** (no remote) — §16.
2. **Container images not rebuilt since `9ea3fd1`.** Later changes are covered by native tests; CI will rebuild them.
3. **Security findings F-02 to F-07** — §14.
4. **Dev database timestamps** written before the UTC fix are skewed (dev data only).
5. **The tools image is 3 GB** (one-shot migrator; could be slimmed later).
6. **Furniture ERP incident (separate project; unresolved):**
   - `docs/incidents/2026-12-08-furniture-erp-docker-vm.md`;
   - its local Supabase database's `public` schema has 0 tables after recovery, and we don't know whether that matches the state before;
   - its Supabase image has a missing layer;
   - a read-only diagnostic plan is ready and awaits your approval.
7. **Disk space:** 11 GB free on the Mac (96% used). Check before large builds.
8. **Not covered yet:**
   - real-device testing; screen-reader walkthrough or axe audit;
   - native-speaker review of the Gujarati copy;
   - S3 driver against a real service.
9. **Deferred Phase 0 items** (§1): boundary lint plugin, `/dev/ui` gallery, `NumberSequence`, policy registry viewer, client-side image compression.

## 19. Infrastructure isolation rules

Full rules: `docs/runbooks/infrastructure-isolation.md` and CLAUDE.md. Enforced by code and tested in `tests/unit/isolation.test.ts`.

- **Native PostgreSQL only** for dev and test.
- **SiteLedger databases only:** names `siteledger` / `siteledger_test` / `siteledger_*`, checked by the app, Prisma config and scripts. Test tooling only touches `siteledger_test` on localhost.
- **Destructive operations need confirmation:** the database name typed back, or `SITELEDGER_CONFIRM` in automation.
- **Restores never overwrite** an existing database or storage directory.
- **Docker builds:** only in a dedicated `siteledger*` context with ≥ 20 GB free, otherwise CI. **Never the Furniture ERP context.**
- **Temporary stacks** use their own compose project name and are removed with their volumes.
- **Global Docker config is never changed.**

## 20. Git commit history (`phase-0/foundation`, newest first)

The final checkpoint commit is listed in the hand-over message. History before this report:

```
b5cda6c UI review: screen matrix (5 widths, en/gu, light/dark), layout and a11y fixes
d8f3d5c CI: migration/structure check, shellcheck, BuildKit images, full-stack smoke test
30b726d Security audit: fix TOTP/recovery-code replay race, add session tests, audit report
de36055 Infrastructure isolation guards; furniture-erp incident record
9ea3fd1 Docker images verified: secret-free build, self-contained worker, Nginx fixes
28ee46f Docker, Nginx, CI pipeline and security gates
4237c69 Encrypted backup/restore scripts, restore drill, duplicate-phone handling
cc5dd9b test: make job tests independent of other test files
38569bb Phase 0: tests (unit, integration, authz matrix, E2E), lint guard rails, UTC sessions
890504b Phase 0: app shell, sign-in, account setup and settings screens
b3e788a Phase 0: scaffold, schema with RLS and audit chain, auth, RBAC, files, jobs
b1519e7 (main) docs: planning v2 — architecture, accounting rules, roadmap, decision register
```

## 21. Local application startup

Prerequisites: Homebrew PostgreSQL 16 running (`brew services start postgresql@16`), Node 22.

```bash
cd ~/ecstaticwebsite
npm install                 # first time only
npm run setup:dev           # first time only: roles, databases, .env with random secrets
npm run db:migrate
npm run db:seed             # first time only: organization + Super Admin from SEED_* in .env
npm run build && npm run start -- --port 3000     # production mode (or: npm run dev)
npm run worker              # second terminal: background jobs
```

## 22. Local application URL

**http://localhost:3000** (English: `/en`, Gujarati: `/gu`).

## 23. Production deployment

See `docs/runbooks/deployment.md`. In short: fill `docker/.env.production` from the example, then run `docker compose -f docker/compose.prod.yml --env-file docker/.env.production up -d --build --wait`, then seed the first Super Admin.

Not yet done, all waiting on hosting (C-7): a real server, domain, certificates, off-site backups.

## 24. Phase 1 readiness checklist

| Item | Status |
|---|---|
| Phase 0 acceptance criteria met (except CI run) | ✅ |
| Owner reviewed the running app and screenshots | ⏳ **your review** |
| Owner approval to start Phase 1 | ⏳ |
| Private GitHub remote approved, so CI runs green | ⏳ decision needed |
| C-1 legal structure and owners (blocks CoA seeding) | 🛑 open |
| C-4 GST status (blocks tax accounts) | 🛑 open |
| CA review of the chart-of-accounts template (C-1e) | 🛑 open |
| `defineAction`, `authorize`, audit, RLS patterns ready for ledger modules | ✅ |
| Ledger write path, posting templates, metric registry | ⏸ Phase 1 (not started) |

Phase 1 can build the ledger **mechanism** without C-1/C-4, but must not seed accounts or tax configuration until they are answered.

## 25. The seven unresolved critical business decisions (doc 15)

| ID | Decision | Needed before |
|---|---|---|
| **C-1** | Legal structure (proprietorship / partnership / LLP / Pvt Ltd), owners and profit shares, capital account type, director money treatment, CA approval of the CoA template | Phase 1 CoA seed |
| **C-2** | Revenue recognition: percentage-of-completion / WIP accruals (AS 7 / ICDS-III), how progress is certified, loss provisioning | Phase 6 (switch built in Phase 1) |
| **C-3** | Owner-paid business expenses: payable to owner vs additional capital | Phase 3 |
| **C-4** | GST: registration type, GSTIN, state, usual rates, input credit, reverse charge | Phase 1 tax accounts |
| **C-5** | Thekedar commission model(s) | Phase 4 |
| **C-6** | Go-live date, sites to migrate, opening balances, historical site costs | Go-live (template in Phase 1) |
| **C-7** | Hosting, key custody (server and backup keys), domain | Staging (Phase 2) |

None of these has been assumed anywhere in the code.

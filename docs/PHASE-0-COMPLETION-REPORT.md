# Phase 0 — Foundation: completion report

Date: 2026-12-08 · Updated 2026-12-09 (GitHub + CI verification, merge into `main`).

| | Status |
|---|---|
| **Technical completion** | ✅ **Complete.** Merged into `main` by pull request [#1](https://github.com/jeetbhalu07/siteledger-erp/pull/1) at merge commit `89e6dc87c05e1b7028ad7ab9376fef56749c6367` (2026-12-09 07:14 UTC), with the owner's written approval to merge. CI on `main` after the merge: [run 48250298924](https://github.com/jeetbhalu07/siteledger-erp/actions/runs/48250298924), all three jobs green (secrets-scan, verify, images). |
| **Owner acceptance** | ⏳ **Pending.** The owner's manual review of the running application is not yet confirmed. This report does not record acceptance until the owner explicitly confirms it. |

**Repository:** https://github.com/jeetbhalu07/siteledger-erp, **private** (verified: `visibility: PRIVATE`).
**Last code commit verified before the merge:** `474666473346dfa21ec20b707da44ba9ef412d41`, [run 48246217073](https://github.com/jeetbhalu07/siteledger-erp/actions/runs/48246217073).
**Branch `phase-0/foundation`** is kept, not deleted.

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
| 0.15 | Dockerfile, prod compose, Nginx | **Verified in CI** | App, worker, tools built by BuildKit in GitHub Actions, Trivy-scanned (0 HIGH/CRITICAL) and smoke-tested (18/18) at the verified commit (§11, §12). |
| 0.16 | CI + gitleaks | **Verified in CI** | Full pipeline green on GitHub Actions (§16); gitleaks pre-commit hook + full-history scan in CI. |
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

Full report: `docs/testing/phase-0-test-report.md`. Same results locally (2026-12-09) and in CI (GitHub-hosted `ubuntu-latest`, PostgreSQL 16 service).

| | Result |
|---|---|
| Unit | **30 / 30 pass** |
| Integration (real PostgreSQL) | **108 / 108 pass** (+1: `audit_verify` tenant scope, F-05) |
| Browser (Playwright, production build, Chrome) | **10 / 10 pass** — 5 journeys, UI matrix (100 captures, 0 issues), 2 XSS tests, 1 cross-site action test |
| Migrations + structure (`verify-db`) | pass — 5/5 migrations, RLS on 10 tables, grants, UTC, audit chains (CI: 27 chains / 97 records) |
| Lint / typecheck / shellcheck / actionlint | pass |
| Production build | pass; no secrets needed |

## 11. Docker image sizes (built by CI with BuildKit, 2026-12-09, `docker image ls`)

| Image | Size | Trivy (HIGH/CRITICAL, fixable) | Notes |
|---|---|---|---|
| `app` | **352 MB** | **0** | Next.js standalone on `node:22-alpine` (Alpine 3.25), npm/npx/corepack/yarn removed |
| `worker` | **249 MB** | **0** | single bundle, no `node_modules`, package managers removed |
| `tools` (migrator/seed) | **2.79 GB** | **0** | deps + sources + Prisma client, no `.next` (was 3.08 GB); package managers removed; one-shot only |

## 12. Full-stack smoke test (CI, 2026-12-09, the images scanned above)

`scripts/smoke-stack.sh` with `SMOKE_PREBUILT=1`: Postgres, migrator, app, worker, Nginx with self-signed TLS under compose project `siteledger-smoke`,
generated secrets, removed with its volumes afterwards. **18 / 18 checks pass:**

- migrator exited cleanly; health reports database, storage and jobs OK
- HTTP → HTTPS 301; login page 200; signed-out home → login 307
- HSTS and CSP headers present
- 5 MB upload → 413 (Nginx); unauthenticated same-origin upload → 401
- app and worker run as `node`; app root filesystem read-only
- **no npm/npx/corepack/yarn in the app, worker and tools images** (new)
- database port not published
- sign-in POSTs → 429 after the burst; page loads stay 200

Idle memory after the checks: app 87 MiB, worker 38 MiB, Postgres 41 MiB, Nginx 4 MiB.

## 13. Backup and restore verification

| Drill | Result |
|---|---|
| Test DB: E2E → encrypted backup (DB + files) → `DROP DATABASE` + delete files → restore → `verify-db --storage` → E2E sign-in, admin and read-only journeys on the restored DB | **Pass** |
| Dev DB: `backup` → `backup:verify` (scratch restore + verify + drop) | **Pass** |
| Backup inside the production compose network | **Deferred** to Phase 8 (depends on hosting, C-7) |

## 14. Security findings

Source: `docs/security/phase-0-security-audit.md` (updated 2026-12-09). No open critical or high findings.

**Fixed:**
- **F-01 (Medium):** TOTP/recovery-code replay race. It was reproduced with 4/4 concurrent sign-ins succeeding; after the fix 1/4 succeeds. Covered by a regression test.
- **F-03 (Medium):** no XSS test. Now covered by `xss.spec.ts`: payloads stored in names and typed into forms render as literal text on every screen and never execute. A second test proves the CSP blocks inline event handlers.
- **F-05 (Low):** `audit_verify` can no longer verify another tenant's chain (migration `20261209090000_audit_verify_scope`, integration test).
- **F-07 (Low):** cross-site server-action POSTs now get 403 from the proxy instead of a Next.js 500 (`security.spec.ts`).
- **F-09, F-10:** Nginx Host forwarding and login rate-limit scope.
- **CI/image findings (2026-12-09):** 35 HIGH/CRITICAL in the bundled npm CLI, removed from all runtime images.

**Open / deferred (remaining security limitations):**

| ID | Severity | Issue | Status |
|---|---|---|---|
| F-02 | Medium | The CSP still permits inline `<script>` elements (`'unsafe-inline'`), because Next.js prerendered shells cannot use nonces and streamed RSC scripts cannot be hashed | Accepted, narrowed: `script-src-attr 'none'`, `frame-src 'none'`, `worker-src`/`manifest-src 'self'` added (ADR-0019 update). Mitigated by React escaping, the lint ban on `dangerouslySetInnerHTML` and the XSS E2E tests |
| F-04 | Low | Recovery codes stored as unsalted SHA-256 | Deferred to pre-go-live hardening (Phase 8) together with F-06: the HMAC switch is one-way and its key must take part in key rotation |
| F-06 | Low | No encryption-key rotation (no key id in ciphertexts) | Deferred to Phase 8 (format change + re-encryption job); key kept in the owner's password manager |
| — | — | `main` has no technical branch protection (needs a paid GitHub plan) | Process control: PR-only merges with owner approval (ADR-0027) |
| — | — | Historical commits `38569bb`, `4237c69`, `9ea3fd1` contain unmasked screenshots of throwaway E2E test credentials | Not reusable: the accounts no longer exist and the test DB is recreated on every run; history kept (audit doc, "Pre-push review") |
| — | — | No external penetration test or real-certificate TLS scan; S3 driver untested against a real service | Before go-live (Phase 8, C-7) |

## 15. Dependency vulnerability findings

- **`npm audit`: 0 vulnerabilities** (all severities).
  - The former high advisory GHSA-7589-6fvf-x4pw (`effect` via `@prisma/config`) is fixed by a scoped npm override pinning the patched `effect` 3.22.6.
  - The allowlist is empty; `npm run audit:check` still gates CI.
- **Trivy:** 0 fixable HIGH/CRITICAL in the app, worker and tools images. Both the Alpine OS packages and the Node packages were scanned.

## 16. CI/CD verification (GitHub Actions)

Repository https://github.com/jeetbhalu07/siteledger-erp (private). Workflow `.github/workflows/ci.yml` runs on pushes to `main` and `phase-*/**`, and on pull requests.

**Final run:** https://github.com/jeetbhalu07/siteledger-erp/actions/runs/48246217073 on commit `474666473346dfa21ec20b707da44ba9ef412d41`.

| Requirement | Job › step | Result |
|---|---|---|
| Full-history secret scanning | `secrets-scan` › gitleaks 8.30.1 (SHA-256-verified release) over all refs | ✅ 21 commits (all refs), checksum OK, no leaks |
| Dependency install | `verify` › `npm ci` | ✅ |
| Typecheck, ESLint, shellcheck | `verify` | ✅ |
| Unit tests | `verify` › `npm test` | ✅ 30/30 |
| Integration tests (PostgreSQL 16), incl. organization isolation (RLS, services, authz matrix) and authentication | `verify` › `npm run test:integration` | ✅ 108/108 |
| Database migrations + structure (RLS, grants, UTC, audit chains) | `verify` › `verify-db` | ✅ 5/5 migrations |
| Production Next.js build | `verify` › `npm run build` | ✅ |
| Browser tests incl. security regressions (XSS, cross-site actions, isolation through the UI) | `verify` › `npm run test:e2e` | ✅ 10/10 |
| Dependency vulnerability gate | `verify` › `npm run audit:check` | ✅ 0 advisories |
| App, worker, tools image builds (BuildKit) | `images` | ✅ 352 MB / 249 MB / 2.79 GB |
| Container scanning (Trivy, HIGH/CRITICAL, exit 1) | `images` › 3 × trivy-action (pinned commit of signed `v0.36.0`) | ✅ 0 / 0 / 0 |
| Full-stack production smoke test | `images` › `scripts/smoke-stack.sh` | ✅ 18/18 |

All test jobs use isolated, throwaway environments:
- a CI-only PostgreSQL service with per-run random secrets;
- a smoke stack with generated secrets and its own compose project, removed with `down -v`.

No production database, production secret or Furniture ERP resource is involved.

**Failures found and fixed on the way to green** (each root-caused; no test, scan or threshold relaxed):

| Run | Failure | Root cause | Fix |
|---|---|---|---|
| 48237632914 | typecheck: 28 × TS2304 `PageProps` | `.next/types` only exists after a local build | `typecheck` runs `next typegen` first |
| 48237968849 | images: action not found | upstream removed tag `0.28.0` | pin the signed `v0.36.0` commit (provenance checked) |
| 48238716878 | image build: `/app/public` not found | empty directory not tracked by git | build stage creates `public/` |
| 48239713521 | Trivy: 35 HIGH/CRITICAL | npm CLI bundled in `node:22-alpine` | package managers removed from all runtime images |
| 48241139374 | runner out of disk | double image storage, rebuild in the smoke test, `.next` in tools | `docker` driver, reuse scanned images, slim tools |
| 48242988072 | smoke: upload 403 instead of 401 | workflow-level `APP_URL` leaked into compose (shell env beats `--env-file`) | job-scoped env; smoke script unsets compose variables |
| 48244627371 | (green) secret scan covered only the pushed commit | gitleaks-action push-event behaviour | verified full-history gitleaks scan |

**Branch protection:** not available. GitHub answered *"Upgrade to GitHub Pro or make this repository public to enable this feature"* (HTTP 403).
Per your decision there is no purchase and no public repository. Instead, a PR-based workflow with your manual approval applies (ADR-0027, CLAUDE.md).

## 17. Performance (this machine: M2, 8 GB RAM; native PostgreSQL; production server on localhost)

- **Time to first byte:** login pages 2–3 ms median (max 8 ms); `/api/health` 2 ms.
- **Memory:**
  - app server 246 MB RSS; dev worker ~125 MB (tsx);
  - containers: app 79 MB, worker 34 MB.
- **Build:** 14.4 s, 760 MB peak.
- **Not measured:** real phones, slow networks, concurrent load.

## 18. Known issues

1. **Remaining security limitations:** F-02 (inline `<script>` elements still permitted by the CSP), F-04 and F-06 deferred, no branch protection, no external pen test (§14).
2. **Dev database timestamps** written before the UTC fix are skewed (dev data only).
3. **The tools image is 2.79 GB** (one-shot migrator; a production-only dependency set is a Phase 8 option).
4. **Furniture ERP incident (separate project; unresolved, untouched since):**
   - `docs/incidents/2026-12-08-furniture-erp-docker-vm.md`;
   - its local Supabase database's `public` schema has 0 tables after recovery, and we don't know whether that matches the state before;
   - its Supabase image has a missing layer;
   - a read-only diagnostic plan is ready and awaits your approval.
5. **Disk space on the Mac** is low (about 11 GB free). Images are built only by CI; there are no local Docker builds.
6. **Not covered yet:**
   - real-device testing; screen-reader walkthrough or axe audit;
   - native-speaker review of the Gujarati copy;
   - S3 driver against a real service.
7. **Deferred items:**
   - Phase 0 (§1): boundary lint plugin, `/dev/ui` gallery, `NumberSequence`, policy registry viewer, client-side image compression.
   - Security (§14): F-04, F-06.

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

```
4746664 CI: scan the full git history for secrets on every run
2c517c0 CI: keep the test job's environment out of the production smoke stack
1490074 CI/Docker: stop running out of runner disk in the images job
16df3f1 Docker: remove bundled package managers from runtime images (Trivy HIGH/CRITICAL)
cb45df3 Docker: create public/ in the build stage
37ff63b CI: pin trivy-action v0.36.0 by commit SHA
8a125bf CI: generate Next.js route types before typechecking
5ff14f9 Security: XSS regression tests, stricter CSP, audit_verify tenant scope, 403 for cross-site actions, patched effect
2df2d60 Phase 0 completion: report, ADRs 0016-0026, runbooks, test report, docs sync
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
b1519e7 docs: planning v2 — architecture, accounting rules, roadmap, decision register   (main)

The documentation commit that adds this report is the next commit on top; its CI run is linked in the pull request.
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
| Phase 0 acceptance criteria met, CI green on GitHub Actions | ✅ |
| Owner approval to start Phase 1 | ⏳ |
| Answers to the Phase 1 questionnaire (`docs/phase-1-questionnaire-gu.md`, C-1…C-7) | ⏳ **no financial or accounting functionality is built before these answers** |
| Private GitHub repository, CI green, Phase 0 merged into `main` (PR #1, `89e6dc8`), CI green on `main` | ✅ |
| Owner's manual review of the running app → **final owner acceptance** | ⏳ **pending your explicit confirmation** |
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

## 26. Technical completion vs owner acceptance

- **Technically complete (2026-12-09):**
  - all Phase 0 tasks are done or formally deferred (§1);
  - CI is green on `main` at merge commit `89e6dc8` ([run 48250298924](https://github.com/jeetbhalu07/siteledger-erp/actions/runs/48250298924));
  - the documentation is current.
- **Owner acceptance:** **not yet given.** It is recorded only after the owner confirms the manual review of the running application, at http://localhost:3000 or from the screenshots in `docs/screenshots/phase-0/`. Until then the sign-off column in `docs/PROGRESS.md` stays ⏳.
- **Carried forward:**
  - remaining security limitations: §14 (F-02 narrowed; F-04, F-06 deferred; no branch protection; no external pen test);
  - deferred tasks: §18 item 7;
  - the seven unresolved business decisions: §25 (C-1…C-7), unchanged and not assumed anywhere.
- **Phase 1** has not started. Its business inputs are collected through `docs/phase-1-questionnaire-gu.md` (Gujarati).

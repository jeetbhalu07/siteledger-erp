# CLAUDE.md — Permanent project instructions

Project: **SiteLedger ERP** (working name). A construction site management, Rojmel, owner-finance, accounting, CRM and ERP web app for an Indian construction contractor.

## Start of every session (mandatory)
1. Read `docs/HANDOVER.md` (current state and next steps) and `docs/PROGRESS.md` (phase tracker).
2. Read `docs/15-open-questions.md`. **Never implement anything that depends on an unanswered 🛑 Critical decision.** Build the mechanism, keep it disabled, and ask.
3. Check `git status` and `git log --oneline -10`.
4. Do not rely on claude-mem or any external memory. The repository is the project memory.

## End of every session (mandatory)
1. Update `docs/HANDOVER.md` (what was done, current state, failing items, exact next steps).
2. Tick items in `docs/PROGRESS.md`.
3. Add or update an ADR in `docs/adr/` for any architectural decision.
4. Commit with a descriptive message (on the phase branch).

## Source of truth for requirements
`docs/01-prd.md` (what) · `docs/08-accounting-rules.md` (money rules — binding) · `docs/05-database-schema.md` (data) · `docs/10-ui-ux-sitemap.md` (UX) · `docs/13-implementation-roadmap.md` (phases, acceptance criteria). If code and docs disagree, stop and reconcile; update the docs in the same commit as the change.

## Non-negotiable rules
### Money & accounting
- Money is `Prisma.Decimal` / `NUMERIC(18,2)` only. Never use JS `number`, `parseFloat`, `Number()` or `toFixed` for money. Over the wire, money is a string.
- **Only `src/modules/ledger` writes `JournalEntry`/`JournalLine`**, via `postVoucher()` inside the same DB transaction as the source document.
- UI captures **intents**; posting templates (`src/modules/ledger/templates`) build lines using **account roles**, resolved through `AccountRoleMap`. Never hardcode account codes or ids.
- Posted entries are immutable. Corrections = reversal + new entry.
- Every money figure shown anywhere comes from the **metric registry** (`src/modules/reports/metrics`). Don't calculate money in components, pages, routes or exports.
- No business constants in code (rates, %, limits, OT multipliers, GST rates, thresholds, account codes). They belong in `PolicySetting` / config tables, seeded via the setup wizard.
- Follow the anti-double-counting rules in `docs/08-accounting-rules.md §4`. Add a reconciliation test for every new posting template.
- Personal-book data must never appear in business reports.

### Quality
- No fake data, no hardcoded financial numbers, no placeholder buttons, no "coming soon" UI. If a feature isn't built, its entry point is not rendered.
- No frontend-only modules. Every screen calls real server actions/queries backed by the database.
- Every server action uses `defineAction` (session → Zod → `authorize` with site scope → transaction → audit).
- Every query on site data uses `scopedWhere(ctx)`.
- Shared Zod schemas for client and server; the server always re-validates.
- **One test suite at a time on `siteledger_test`.** The integration and E2E suites each rebuild the test database. Each holds a PostgreSQL advisory lock on `siteledger_test` for its whole run (`tests/support/test-db-lock.ts`); a second suite fails at once ("siteledger_test is in use by …"), and `scripts/db/reset-test-db.sh` holds the same lock for its whole reset (refusing while a suite holds it). Run `test:integration`, `test:e2e` and `db:test:reset` one after another, never in parallel; never remove or bypass this lock.
- Tests are required for each change: unit for calculations, integration (real Postgres) for services and postings, the authz matrix for new actions, and E2E for new journeys.
- Fail fast (docs/12 "Verification discipline"): `set -euo pipefail`, check each verification's exit code explicitly, never commit or push after a failed check, never weaken assertions or disable tests/scans, keep E2E retries bounded and waits condition-based.

### UX
- Mobile-first (design at 360 px first). Simple mode must not contain accounting vocabulary (debit, credit, journal, ledger, voucher, Dr/Cr) in en or gu; the CI vocabulary scan enforces this.
- Every user-facing string goes in `messages/en.json` and `messages/gu.json` (same keys; keys use underscores, never dots), never inline. The unit test checks key parity, placeholders and the simple-mode vocabulary.
- Format money with `formatINR()` (Indian grouping); dates dd-MM-yyyy in Asia/Kolkata; FY is April–March.
- Quick entry target: 10–15 s. Don't add required fields to quick actions without updating doc 10.

### Security
- Never commit secrets. `.env*` is git-ignored (except `.env.example` with dummy values). Never print secrets in logs.
- Never weaken DB triggers, grants, or audit-log immutability.
- Destructive or irreversible actions in the app need permission + confirmation + audit (+ step-up for sensitive ones).

## Infrastructure isolation (mandatory — see docs/runbooks/infrastructure-isolation.md)
Incident 2026-12-08: a SiteLedger image build filled another project's Docker VM (`docs/incidents/2026-12-08-furniture-erp-docker-vm.md`).
- Local dev and tests use **native PostgreSQL 16** only. Do not start Docker containers for development.
- Only databases named `siteledger` (dev), `siteledger_test` (tests), `siteledger_restore_check` / `siteledger_<suffix>` (restores). Guards in `src/config/database-guard.ts` and `scripts/lib-env.sh` enforce this — never weaken them.
- Destructive DB operations require the typed database name or `SITELEDGER_CONFIRM=<db>`; never set it for anything but `siteledger_test` in automation.
- **Never use another project's Docker context** (e.g. `colima-furniture-erp`) — never build, run, prune or restart anything in it, and never touch the Furniture ERP containers, images, volumes or the backup `~/Backups/colima-furniture-erp-datadisk-before-repair-20261208-1316`.
- Images are built by CI (GitHub Actions: BuildKit build, Trivy HIGH/CRITICAL gate, full-stack smoke test), or locally only via `scripts/docker-build.sh` in a dedicated `siteledger*` context with ≥ 20 GB free disk. Use BuildKit. Runtime images contain no npm/npx/corepack/yarn (ADR-0027); never add them back. Temporary stacks use their own compose project name and are removed with `down -v`.
- Never change the user's global Docker config or default context.
- The owner's machine is a MacBook Pro M2 with 8 GB RAM: keep one dev server at a time, no unnecessary containers, check free disk before large builds.

## Tech stack
Next.js 16 (App Router, Cache Components) + TypeScript strict · Tailwind v4 + shadcn/ui · Prisma 7 (adapter-pg) + PostgreSQL 16 · Auth.js v5 · Zod · React Hook Form · next-intl (en/gu) · pg-boss · local encrypted file store or S3 · Vitest + Playwright (installed Chrome) · Docker (prod only) + Nginx.
Planned for later phases: Recharts, TanStack Table, @react-pdf/renderer, ExcelJS.

## Commands
```
npm run setup:dev                 # once: roles, siteledger + siteledger_test DBs, .env with random secrets, dev backup key pair
npm run db:migrate && npm run db:seed   # migrations; first org + Super Admin from SEED_* in .env
npm run dev                       # http://localhost:3000  (worker: npm run worker)
npm run lint | typecheck | test | test:integration | test:e2e   # typecheck runs `next typegen` first; e2e: production build on :3100 against siteledger_test
npm run build                     # next build (no secrets needed) + worker bundle
npm run verify:db                 # structure: migrations, RLS, grants, UTC, audit chains
npm run backup | backup:verify -- --identity <key> | restore
npm run audit:check               # dependency advisories (allowlist: security/audit-allowlist.json)
scripts/docker-build.sh           # images — dedicated siteledger Docker context only
scripts/smoke-stack.sh            # full prod-stack smoke test — CI or dedicated context only
```
`npm run verify:ledger [-- <owner-url>]` checks the ledger reconciliation invariants (read-only; CI runs it after the integration tests).
`npm run demo:seed` creates the labelled synthetic demo organization `demo-review` in the dev DB for manual review (idempotent; credentials only in `.secrets/demo.json`; see `docs/runbooks/demo-review.md`).

## Git
- Remote: `origin` = https://github.com/jeetbhalu07/siteledger-erp (**private** — never make it public).
- `main` has **no technical branch protection** (needs a paid GitHub plan; owner chose not to buy one). It is protected by process (ADR-0027):
  work on `phase-N/<topic>` branches, open a pull request into `main`, CI must be green on the PR's last commit, and the
  owner approves the merge in writing. Never push directly to `main`, never force-push, never delete remote branches,
  and never merge a PR yourself.
- Use small, descriptive commits. Keep migrations in the same commit as the code that uses them.
- A gitleaks pre-commit hook is active (`git config core.hooksPath .githooks`).
- Pushing the current phase branch is allowed; creating other remotes/repositories needs the owner's approval.
- Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

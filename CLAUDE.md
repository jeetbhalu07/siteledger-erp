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
- Tests are required for each change: unit for calculations, integration (real Postgres) for services and postings, the authz matrix for new actions, and E2E for new journeys.

### UX
- Mobile-first (design at 360 px first). Simple mode must not contain accounting vocabulary (debit, credit, journal, ledger, voucher, Dr/Cr) in en or gu; the CI vocabulary scan enforces this.
- Every user-facing string goes in `messages/en/*.json` and `messages/gu/*.json`, never inline.
- Format money with `formatINR()` (Indian grouping); dates dd-MM-yyyy in Asia/Kolkata; FY is April–March.
- Quick entry target: 10–15 s. Don't add required fields to quick actions without updating doc 10.

### Security
- Never commit secrets. `.env*` is git-ignored (except `.env.example` with dummy values). Never print secrets in logs.
- Never weaken DB triggers, grants, or audit-log immutability.
- Destructive or irreversible actions in the app need permission + confirmation + audit (+ step-up for sensitive ones).

## Tech stack
Next.js (App Router) + TypeScript strict · Tailwind v4 + shadcn/ui · Prisma + PostgreSQL 16 · Auth.js v5 · Zod · React Hook Form · Recharts · TanStack Table · next-intl (en/gu) · pg-boss · S3 (MinIO in dev) · @react-pdf/renderer · ExcelJS · Vitest + Testcontainers + Playwright · Docker + Nginx.

## Commands (fill in when Phase 0 lands)
```
docker compose -f docker/compose.dev.yml up -d   # Postgres + MinIO
npm run dev | lint | typecheck | test | test:integration | test:e2e
npx prisma migrate dev
npm run verify:ledger     # reconciliation invariants
```

## Git
- `main` is protected by convention: work on `phase-N/<topic>` branches and merge after the owner signs off on the demo.
- Use small, descriptive commits. Keep migrations in the same commit as the code that uses them.
- Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

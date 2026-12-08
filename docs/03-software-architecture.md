# 03 — Software Architecture

Version 2 (2026-12-08). Changes from v1: configuration engine, intent → posting-template layer, books, metric registry, simple/advanced UI modes, PWA offline queue moved into the MVP.

## 1. Style
**Modular monolith** in one Next.js (App Router) application. One deployable, one PostgreSQL database, strict internal module boundaries. This suits a single business with tens of users: simple to operate, transactional consistency across modules (critical for accounting), and modules can be extracted later if ever needed.

```
Browser (React Server Components + client islands, PWA)
        │  HTTPS (Nginx: TLS, gzip, rate limit, body limits)
        ▼
Next.js app (Node runtime)
 ├─ app/            routes, layouts, pages (RSC), route handlers (/api/*)
 ├─ server actions  thin: parse (Zod) → authorize → call service
 ├─ modules/*/      domain services (business rules, no HTTP)
 │    └─ uses ledger/posting-engine for every money movement
 ├─ lib/db          Prisma client, transaction helper, decimal utils
 └─ jobs            scheduled jobs (recurring entries, backups check, reminders)
        │
        ├── PostgreSQL 16 (primary data, NUMERIC money, RLS-free; authz in app)
        └── S3-compatible storage (MinIO self-hosted, or AWS S3 / Cloudflare R2)
```

## 2. Tech stack (as requested, with versions to pin at Phase 0)
| Concern | Choice | Notes |
|--------|--------|-------|
| Framework | Next.js 15+ App Router, React 19, TypeScript strict | `output: "standalone"` for Docker |
| UI | Tailwind CSS v4, shadcn/ui (Radix), lucide icons | design tokens in CSS vars for light/dark |
| Forms | React Hook Form + Zod (`@hookform/resolvers`) | same Zod schemas used server-side |
| Charts | Recharts | |
| Tables | TanStack Table (with shadcn data-table) | server-side pagination/filter |
| ORM | Prisma 6 + PostgreSQL 16 | `Decimal` fields; raw SQL for heavy reports |
| Money math | `Prisma.Decimal` (decimal.js) — never JS `number` | lint rule bans `parseFloat` / `Number()` on money |
| Auth | Auth.js v5 (credentials + optional email/OTP), database sessions | Argon2id password hashing |
| i18n | next-intl (en, gu) | numbers/dates via `Intl` with `en-IN` / `gu-IN` |
| Dates | date-fns + date-fns-tz, zone Asia/Kolkata | DB stores `DATE` for business dates, `TIMESTAMPTZ` for events |
| Files | AWS SDK v3 S3 client, presigned PUT/GET | MinIO in docker-compose |
| PDF | `@react-pdf/renderer` | server-generated, consistent print layout |
| Excel | ExcelJS | streamed for large exports |
| Jobs | `pg-boss` (Postgres-backed queue/cron) | no Redis needed |
| Logging | pino (JSON) | request id correlation |
| Testing | Vitest, Testcontainers (Postgres), Playwright | see doc 12 |
| Container | Docker, docker-compose, Nginx | see doc 14 |

## 3. Source layout
```
/src
  /app
    /(auth)/login
    /(app)/[locale]/dashboard, sites, labour, rojmel, owner, inventory,
           crm, vendors, machinery, accounts, reports, settings
    /api/files/presign, /api/export/[report], /api/health
  /modules
    /core          users, roles, permissions, audit, settings, fiscal-years, numbering
    /ledger        chart of accounts, posting engine, vouchers, reconciliation, period locks
    /sites         sites, milestones, change orders, documents, closure
    /parties       clients, suppliers, contractors, workers (shared "Party" master)
    /labour        attendance, wage runs, advances, payments
    /rojmel        quick entries, approvals, recurring, day close
    /owner         owner transactions → owner ledgers
    /inventory     materials, purchases, stock moves, valuation
    /crm           leads, quotations, contracts, invoices, receipts, follow-ups
    /vendors       agreements, bills, payments, TDS
    /machinery     equipment, allocation, rental, fuel, maintenance
    /reports       report queries, P&L engine, overhead allocation, exports
    /dashboard     KPI aggregations
    each module: schema.ts (Zod) · service.ts · queries.ts · actions.ts · permissions.ts · __tests__
  /components      ui (shadcn), forms, data-table, charts, money-input
  /lib             db.ts, decimal.ts, money-format.ts, date.ts, authz.ts, s3.ts, i18n
/prisma            schema.prisma, migrations/, seed.ts (CoA template, roles)
/messages          en.json, gu.json
/tests             e2e (Playwright), fixtures
/docker            Dockerfile, nginx.conf, compose files, backup scripts
/docs
```

### v2 additions to the layout
```
/src/modules
  /config        PolicySetting registry (Zod per key), effective-date resolution, setup wizard, CoA templates per legal structure
  /ledger/templates   one file per intent: (intent, input, policies, roles) → PostingRequest; versioned; exhaustive tests
  /owners        owners, owner transactions, personal books, owner summaries
  /reports/metrics    metric registry — the ONLY place money figures are computed
  /ux            preferences, category usage, recent items, UX metrics
/src/app/[locale]/add/*   quick-action screens (Simple mode)
/src/sw          service worker: offline draft queue with idempotency keys
```

### Request flow for a quick entry
```
Quick "Money out" form ──(intent: EXPENSE_PAID | OWNER_PAID_EXPENSE…, plain fields)──► server action
  → Zod → authorize → config.resolve(policies @ date) → ledger.templates[intent].build(...)
  → ledger.postVoucher(tx) (DB checks: balanced, book, P&L guard, period, site closed)
  → audit.log → ux.recordUsage → return ResultSentence (plain language, gu/en)
```

### Module rules
- A module may call another module **only through its exported service functions**, never its tables directly (enforced by `eslint-plugin-boundaries`).
- **Only `ledger/posting-engine` writes `JournalEntry`/`JournalLine`.** Every business document (Rojmel entry, supplier bill, wage run, invoice…) calls `postVoucher()` inside the same DB transaction that saves the document.
- Reports read from the ledger + document tables; they never recompute money from source documents in a way that could disagree with the ledger.

## 4. Key design decisions (ADR summary)
| # | Decision | Why |
|---|----------|-----|
| ADR-1 | Double-entry ledger is the single source of financial truth | Eliminates double-counting; trial balance proves correctness |
| ADR-2 | Site as an **accounting dimension** on journal lines (not separate ledgers per site) | Site P&L = filter; transfers between sites are just lines |
| ADR-3 | Posted vouchers immutable; correction = reversal + new voucher | Audit integrity |
| ADR-4 | Party master shared by clients/suppliers/contractors/workers/owner | One person can be both supplier and client; one sub-ledger mechanism |
| ADR-5 | Perpetual inventory, weighted-average cost per location | Simple, accurate enough for construction materials |
| ADR-6 | Overhead allocation computed in reporting layer by default (optional posting at year end) | Avoids polluting the ledger; allocation method can be changed retroactively |
| ADR-7 | Authorization in the service layer (not only UI) with site scoping applied in every query helper | Defense in depth |
| ADR-8 | Postgres-backed job queue (pg-boss) | One less service to run |
| ADR-9 | Single-tenant (one business per deployment) unless doc 15 says otherwise; `companyId` column kept on core tables for future multi-firm | Keeps queries simple but leaves door open |
| ADR-10 | PWA with offline draft queue for attendance/Rojmel (in MVP — mobile-first priority) | Sites with weak network |
| ADR-11 | Intent → posting template → account roles → AccountRoleMap | Users never see Dr/Cr; legal-structure differences live in config + templates, not scattered `if`s |
| ADR-12 | Effective-dated `PolicySetting`, hard policies lock after first posting | No hardcoded assumptions; history never rewritten |
| ADR-13 | Separate owner personal books | Track every owner rupee without polluting business books |
| ADR-14 | Metric registry as single calculation layer | No duplicate financial calculations |
| ADR-15 | Simple / Advanced UI modes over the same services | Non-accountant usability without a second code path |

Full ADR texts: [docs/adr/](adr/).

## 5. Transaction & concurrency model
- `withTx(fn)` helper wraps `prisma.$transaction` at `SERIALIZABLE` for postings that check balances/stock, `READ COMMITTED` otherwise; automatic retry on serialization failure (3×).
- Voucher numbering via a `NumberSequence` row locked `FOR UPDATE` inside the same transaction → gap-free per FY/type.
- Optimistic concurrency on editable documents via `version` integer column.
- Idempotency key on create actions (client-generated UUID) to prevent double submission from flaky mobile networks.

## 6. Caching
RSC data fetched per request (`dynamic = "force-dynamic"` for financial pages). Dashboard aggregates may use a materialized view `mv_daily_site_totals` refreshed after posting (debounced job) — only if performance requires it.

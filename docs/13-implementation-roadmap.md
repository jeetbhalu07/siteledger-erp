# 13 — Implementation Roadmap, MVP Scope & Acceptance Criteria

Version 2 (2026-12-08). Replaces v1 (phases re-ordered: UX quick entry, owners and offline moved earlier; CRM pipeline, full machinery and bank rec moved after the MVP).

## 1. Ground rules for every phase
- Work happens on a feature branch per phase, merged after the owner signs off on the demo. Progress is tracked in [PROGRESS.md](PROGRESS.md) and session state in [HANDOVER.md](HANDOVER.md).
- **Definition of Done:** migrations + seed; services with Zod validation and server-side authorisation; audit logging; UI wired to real services (no placeholders); en + gu strings; Simple-mode vocabulary check; unit + integration + reconciliation tests green; E2E for the phase's journeys; docs updated; demo.
- Nothing irreversible is enabled without the matching 🛑 decision from doc 15. If a decision is still open, the mechanism is built but stays disabled, and the setup wizard asks for the decision.

## 2. MVP scope (what is needed to replace the books and the Rojmel at go-live)
| In MVP | Deferred to post-MVP (v1.1+) |
|-------|-------------------------------|
| Auth, roles, site scope, audit, setup wizard, policies | SSO, client portal |
| Ledger core, CoA per legal structure, vouchers (Advanced mode), TB, income statement, balance sheet | Cash-flow statement, FY close automation for partnership appropriation (manual journal in MVP) |
| Sites (info, client, contract, change orders, budget, milestones, progress, photos/docs) | BIM/drawings versioning |
| Quick entry (money out/in, move money, snap bill, recent, favourites), Rojmel register, approvals, recurring, day close, **offline drafts** | Full offline mode for every screen |
| Owners: all owner intents, payable to owner, personal book, monthly owner summary | — |
| Labour: workers, 5 wage types, rule sets, holidays, attendance (one-click), piece work, thekedar (supply & contract), advances, wage runs, payments, payslips | Biometric/face attendance, PF/ESI |
| Vendors & contractors: profiles, agreements/work orders, bills, advances, payments, ageing; optional TDS deduction at bill/payment | TDS returns, 26Q export |
| Materials: master, purchase to store/site/direct, consumption, transfer, return, wastage, stock count, WAC | Purchase orders & GRN matching, reorder alerts |
| Client billing: contracts, payment milestones, RA/final/CO bills (GST optional), advances, receipts, retention, ageing, statement | Leads, quotations, follow-ups (CRM pipeline) |
| Machinery **costs** through categories and rent bills, tagged to sites | Equipment register, allocations, utilisation |
| Site 360, P&L, budget variance, projected profit, overhead allocation, dashboards (Simple & Advanced) | Custom report builder UI (MVP ships the fixed report catalogue with period × dimension filters) |
| Reports: daily/weekly/monthly/quarterly/yearly/custom × site/owner/labour/contractor/category — print, PDF, Excel | Scheduled email reports |
| Site closure (checklist, report, lock, reopen) | — |
| Backups, PITR, restore runbook + automated restore test | Multi-region DR |
| | Bank statement import & reconciliation (manual "mark as cleared" in MVP) |
| | GST return summaries (GSTR-1/3B helpers), e-invoice, Tally XML |
| | WIP accrual posting, *if C-2 decides it is not needed at go-live* |

## 3. Phases
| Phase | Scope | Depends on decision | Est. |
|------|------|--------------------|------|
| **0. Foundation** | Detailed below | none | 1.5 wk |
| **1. Configuration & ledger core** | Setup wizard (company, legal structure, owners, GST/TDS mode, FY, cash/bank accounts), PolicySetting registry, CoA templates ×4 legal structures, AccountRoleMap, books, posting engine + DB triggers, numbering, intent template framework, Advanced-mode vouchers (receipt/payment/contra/journal) + reversal, cash/bank book, ledger, TB, period lock, opening-balance import template, metric registry skeleton | **C-1, C-4** (to seed the real company; engine is built and tested for all variants regardless) | 2.5 wk |
| **2. Sites, quick entry & Rojmel** | Parties, sites (full info, budget lines, milestones, progress, documents/photos via S3), categories (gu/en, icons, mapping), quick Money out / in / move money, snap bill, recent & favourites, smart defaults, duplicate guard, Rojmel day view, approvals, recurring, supervisor imprest, day close, offline draft queue, first Simple dashboard, daily Rojmel report (print/PDF/Excel), staging environment | C-7 (staging host) | 2.5 wk |
| **3. Owners** | Owner intents (all), personal books, payable-to-owner, owner history, site-wise owner spend, monthly owner summary, owner report | **C-3** | 1.5 wk |
| **4. Labour** | Workers, categories, wage rates (5 types), rule sets & assignments, holidays, one-click attendance, transfers, piece work, thekedar terms & modes, advances, wage runs, payments (incl. owner-paid), payslips gu/en, labour reports | **C-5**, N1, N2 (asked in wizard) | 2.5 wk |
| **5. Vendors, contractors & materials** | Profiles, agreements/work orders, bills (material/service/sub-contract/rent incl. machinery hire), optional TDS, advances, payments + allocation, ageing; material master, stock locations, quick material purchase, consumption, transfers, returns, wastage, counts, WAC valuation | — | 2.5 wk |
| **6. Client billing** | Contracts, payment milestones, change orders billing, RA/final bills (GST optional, retention, client TDS), advances, quick client payment + allocation, ageing, client statement, bill PDF with branding | **C-2** (WIP policy), #23 branding | 2 wk |
| **7. Site 360, P&L, reports, closure** | Complete metric registry, site 360 page, budget variance, ETC/EAC/projected profit, overhead allocation, Advanced dashboard, report catalogue (period × dimension), PDF/Excel/print, income statement & balance sheet, closure checklist/report/lock/reopen with cash-vs-profit bridge | — | 3 wk |
| **8. Hardening & go-live** | Performance on a 5-year seed, security review, PWA polish, production deploy, monitoring, data migration from Excel, opening balances, training material (gu/en videos/cheatsheets), 2-week UAT parallel run | **C-6, C-7** | 2.5 wk |
| **MVP total** | | | **~20 weeks** |
| 9+. Post-MVP | CRM pipeline, machinery register, bank reconciliation import, GST/TDS returns, cash-flow statement, POs, Tally export, WhatsApp | | backlog |

Early value: after Phase 3 (~8 weeks) the office can run the daily Rojmel and the owner money book in production, if C-6/C-7 are settled early.

## 4. Phase 0 — Foundation (detailed plan)
Starts once this roadmap is approved. It depends on **no** critical accounting decision.

| # | Task | Deliverable / check |
|---|------|--------------------|
| 0.1 | Scaffold Next.js (App Router, TS strict, `src/`), ESLint (incl. boundaries, `no-restricted-syntax` for float money), Prettier, path aliases | `npm run lint && npm run typecheck` pass |
| 0.2 | Tailwind v4 + shadcn/ui init; design tokens light/dark; Inter + Noto Sans Gujarati; base components (Button, Input, Sheet, Dialog, Toast, DataTable shell) | Storybook-free component gallery route `/dev/ui` (dev only) |
| 0.3 | next-intl with `en`/`gu`, locale routing, `simple.json`/`advanced.json` message split, vocabulary-scan test harness | Switching language works; scan test runs |
| 0.4 | `docker/compose.dev.yml`: Postgres 16, MinIO (+ bucket init), Mailpit (optional) | `docker compose up` healthy |
| 0.5 | Prisma setup, `lib/db.ts`, `withTx` (isolation + retry), Decimal utils (`lib/decimal.ts`, `money-format.ts` en-IN/gu-IN), date utils (IST, FY of date, quarter of date) | Unit tests for decimal/format/FY/quarter |
| 0.6 | Core schema migration: Company, User, Role, RolePermission, UserRole, UserSiteAccess, Session, AuditLog (hash chain + DB grants), NumberSequence, PolicySetting, UserPreference, Attachment, BackupRun | `prisma migrate dev` clean; raw-SQL grants applied |
| 0.7 | Auth.js v5 credentials + DB sessions, Argon2id, lockout, TOTP 2FA (enforced for privileged roles), step-up re-auth helper | Login/logout/2FA E2E |
| 0.8 | Permission registry (`module.action` strings), seeded system roles (6), `authorize()` + `scopedWhere()` helpers, action wrapper (`defineAction`: session → Zod → authz → tx → audit) | Authz matrix test harness with sample actions |
| 0.9 | Audit service + viewer page (Advanced) + hash-chain verify job | Tamper test fails verification |
| 0.10 | App shell: mobile bottom nav + "+" sheet (wired only to screens that exist; entries for later phases are **not rendered**, not stubbed), desktop sidebar, Simple/Advanced mode toggle (`ui.advanced`), theme, language, user menu | Responsive screenshots at 360/768/1280 |
| 0.11 | Settings: users (create/disable/reset password), roles & permissions view, site-access assignment UI (sites list empty until Phase 2), policy registry viewer | E2E: admin creates supervisor user |
| 0.12 | File storage: presign upload/download routes, MIME/size allowlist, image compression util (client), Attachment records | Upload + download E2E against MinIO |
| 0.13 | pg-boss worker process + health route `/api/health` | Health returns DB + S3 status |
| 0.14 | Backups (dev): `scripts/backup.sh` (pg_dump -Fc + age encryption + MinIO mirror), `scripts/restore.sh`, restore-verify script; runbook updated | Backup → wipe → restore → app logs in |
| 0.15 | Dockerfile (multi-stage, non-root, standalone), `compose.prod.yml` draft with Nginx | `docker compose -f compose.prod.yml up` serves login over HTTPS (self-signed locally) |
| 0.16 | CI (GitHub Actions): lint, typecheck, unit, integration (Postgres service), build, Playwright smoke, Trivy; secret scanning (gitleaks) pre-commit + CI | CI green on PR |
| 0.17 | Seed: system roles/permissions, a Super Admin from env vars (no default password in code) | Fresh DB → first login forces password change + 2FA setup |

Phase 0 explicitly does **not** create: chart of accounts, posting templates, categories, wage rules, or any financial figure.

> **As built (2026-12-08):** see `docs/PHASE-0-COMPLETION-REPORT.md` §1 for per-task status and deviations — native PostgreSQL instead of 0.4 (ADR-0022), encrypted proxied uploads instead of presigned MinIO (ADR-0020), `Organization`/`OpsRun` naming, and items deferred to Phase 1/2 (boundary lint, `/dev/ui`, `NumberSequence`, policy viewer, client image compression).

## 5. Phase-wise acceptance criteria
**Phase 0 — Foundation**
1. A fresh clone + `docker compose up` + `npm run dev` gives a working login in en and gu.
2. Super Admin is created only from env vars; first login forces password change and 2FA.
3. The authz test harness proves: unauthenticated → 401, missing permission → 403, out-of-scope site → 403.
4. Every mutation writes an audit row; the hash chain verifies; editing an audit row via SQL as the app role fails.
5. File upload/download works through presigned URLs; a disallowed MIME type is rejected.
6. Backup → drop DB → restore → login succeeds (scripted, documented).
7. CI is green; gitleaks finds no secrets; the production Docker image runs as non-root.

**Phase 1 — Configuration & ledger core**
1. The setup wizard creates the company, owners and policies; hard policies lock after the first posting.
2. A CoA is generated correctly for each of the 4 legal structures (snapshot tests reviewed by the CA).
3. The DB rejects: unbalanced entries, single-line entries, both-side lines, edits/deletes of posted lines, postings into locked periods, P&L lines on non-P&L intents, cross-book lines.
4. Voucher numbers are gap-free per type and FY under concurrent load (parallel test).
5. TB balances; cash/bank book continuity holds; reversal restores balances exactly.
6. The opening-balance import validates and posts an OPENING voucher that balances.

**Phase 2 — Sites, quick entry & Rojmel**
1. A supervisor on a 360 px viewport completes a "Money out" in ≤ 5 s machine time (Playwright); moderated test median ≤ 15 s.
2. An entry created offline syncs exactly once after reconnect.
3. Simple-mode screens pass the vocabulary scan in en and gu.
4. Approval rules route entries correctly; a user cannot approve their own entry.
5. The Rojmel day view's opening/closing match the cash book; day close records differences.
6. A supervisor cannot see or post to unassigned sites (matrix test).
7. The daily Rojmel PDF/Excel matches the screen figures (parity test).

**Phase 3 — Owners**
1. Every owner intent posts the expected roles for all 4 legal structures (matrix test).
2. An owner-paid expense raises cost once and raises payable-to-owner by the same amount; the personal mirror matches.
3. Capital, withdrawal, reimbursement, loan and personal entries change business profit by exactly 0.
4. Personal-book lines never appear in any business report (isolation test).
5. The monthly owner summary totals = ledger movements for that owner.

**Phase 4 — Labour**
1. The wage engine matrix (5 types × rule variations × holidays) matches owner-reviewed expected tables.
2. Changing a rule set or rate does not alter past attendance amounts.
3. Worker balance = earned − paid − advance recovered; WAGES_PAYABLE and ADVANCE_LABOUR control accounts = Σ sub-ledgers.
4. One-click attendance for 30 workers saves in one request (≤ 1 s server); a double-site conflict is blocked.
5. Thekedar supply mode accrues to the thekedar with the configured commission.

**Phase 5 — Vendors, contractors & materials**
1. INVENTORY control = Σ stock valuation for every location and date tested.
2. Stock purchases do not hit site cost until consumption; direct-consume purchases do, exactly once.
3. Site-to-site transfers leave total cost unchanged; WAC is conserved (property tests).
4. A duplicate supplier bill number per supplier is rejected; AP ageing equals open bill balances.
5. Optional TDS posts only when enabled and applicable.

**Phase 6 — Client billing**
1. Invoices compute GST correctly for none/regular/composition × intra/inter-state, and retention and client TDS are posted to the right accounts.
2. Client advances are not revenue until adjusted; auto-allocation to the oldest bill is correct.
3. Client outstanding = invoices − receipts − adjusted advances; ageing buckets are correct.
4. The WIP accrual mechanism (if C-2 enables it) posts and auto-reverses, with approval and audit.

**Phase 7 — Site 360, P&L, reports, closure**
1. Metric parity: dashboard = site 360 = reports = closure for identical filters.
2. Σ site profit after allocation + unallocated overhead = business profit, for every allocation method.
3. The golden-scenario site's closure report matches the hand-calculated YAML (all 16 questions); the profit→cash bridge reconciles.
4. Every report supports all required periods and dimensions and exports PDF/Excel that match the screen.
5. A closed site rejects postings; reopen requires permission, reason and step-up auth, and is audited.
6. The income statement and balance sheet tie to the TB.

**Phase 8 — Hardening & go-live**
1. p95 dashboard < 1.5 s and quick-entry save < 500 ms on a 5-year seed.
2. Security checklist (doc 11) passes; dependency and image scans are clean of high/critical issues.
3. Production backup + PITR are configured; a restore drill to a clean server passes all reconciliation tests within the 2 h RTO.
4. Opening balances are imported and the TB is agreed with the CA.
5. In the 2-week parallel run, daily cash closing matches the physical book; differences are explained.
6. Owner sign-off.

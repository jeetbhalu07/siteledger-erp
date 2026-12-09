# Project Progress Tracker

Last updated: 2026-12-09

## Overall status
| Phase | Name | Status | Blocked by | Branch | Sign-off |
|------|------|--------|-----------|--------|---------|
| — | Planning & architecture | ✅ Done (v2) — conditionally approved | — | main | Owner conditional approval 2026-12-08 |
| 0 | Foundation | ✅ Technically complete — merged into `main` (PR #1, `89e6dc8`), CI green on `main` | — | phase-0/foundation (merged) | ⏳ Owner acceptance pending manual review |
| 1 | Configuration & ledger core | 🔨 Started 2026-12-09 — policy-neutral work only; gates G1/G3/G4/G6 closed (`docs/phase-1-decision-gate.md`) | C-1, C-3, C-4, C-6 (gated items only) | phase-1/accounting-engine | — |
| 2 | Sites, quick entry & Rojmel | ⏸ | C-7 (staging) | — | — |
| 3 | Owners | ⏸ | C-3 | — | — |
| 4 | Labour | ⏸ | C-5 | — | — |
| 5 | Vendors, contractors & materials | ⏸ | — | — | — |
| 6 | Client billing | ⏸ | C-2, branding | — | — |
| 7 | Site 360, P&L, reports, closure | ⏸ | — | — | — |
| 8 | Hardening & go-live | ⏸ | C-6, C-7 | — | — |

Legend: ✅ done · 🔄 in progress · ⏳ ready · ⏸ not started · ⛔ blocked

## Critical decisions (from doc 15)
| ID | Decision | Status | Answer / date |
|----|---------|--------|---------------|
| C-1 | Legal structure & owners | ❓ Open | |
| C-2 | Revenue / WIP / AS 7 policy | ❓ Open (CA) | |
| C-3 | Owner-paid expense: payable vs capital | ❓ Open | |
| C-4 | GST status | ❓ Open | |
| C-5 | Thekedar commission model | ❓ Open | |
| C-6 | Go-live date & opening balances | ❓ Open | |
| C-7 | Hosting & key custody | ❓ Open | |

## Planning deliverables
- [x] PRD v2 · [x] Business analysis · [x] Architecture v2 · [x] ER diagram v2 · [x] Schema v2
- [x] Module map · [x] User journeys v2 · [x] Accounting rules v2 · [x] API architecture · [x] UX sitemap v2
- [x] Security · [x] Testing v2 · [x] Roadmap v2 (MVP, Phase 0 plan, acceptance criteria) · [x] Deployment
- [x] Open questions classified · [x] Architecture review · [x] ADRs 0001–0015 · [x] Backup/restore runbook
- [x] CLAUDE.md · [x] Git initialised

## Phase 0 checklist (from doc 13 §4) — details in docs/PHASE-0-COMPLETION-REPORT.md
- [x] 0.1 Scaffold & lint rules *(boundary lint plugin deferred to Phase 1)*
- [x] 0.2 Tailwind/shadcn, tokens, fonts *(`/dev/ui` gallery replaced by the screenshot matrix)*
- [x] 0.3 i18n en/gu + vocabulary scan *(one file per locale, not simple/advanced split)*
- [x] 0.4 ~~Docker dev services~~ superseded by native PostgreSQL (ADR-0022)
- [x] 0.5 Prisma, transactions, decimal/date utils
- [x] 0.6 Core schema migration + grants *(NumberSequence deferred to Phase 1)*
- [x] 0.7 Auth.js, Argon2id, 2FA, step-up
- [x] 0.8 Permissions, roles, authorize/scopedWhere, defineAction
- [x] 0.9 Audit service, viewer, hash-chain verify
- [x] 0.10 App shell, modes, theme
- [x] 0.11 Settings: users, roles, site access *(policy viewer deferred: no policies before Phase 1)*
- [x] 0.12 File storage *(encrypted proxied uploads, ADR-0020; client image compression deferred to Phase 2)*
- [x] 0.13 pg-boss worker, health route
- [x] 0.14 Backup/restore scripts (dev) — drill passed
- [x] 0.15 Dockerfile + prod compose + Nginx — built, Trivy-scanned (0 HIGH/CRITICAL) and smoke-tested (18/18) in CI
- [x] 0.16 CI + gitleaks — private repo `jeetbhalu07/siteledger-erp`, full pipeline green (completion report §16); full-history gitleaks in CI
- [x] 0.17 Seed (roles, Super Admin from env)

## Phase 0 extras completed
- [x] Security audit (`docs/security/phase-0-security-audit.md`), F-01 replay race fixed
- [x] UI review matrix (`docs/ui-review-phase-0.md`)
- [x] Infrastructure isolation guards + runbook; incident record for the Furniture ERP VM
- [x] ADRs 0016–0027; deployment, backup and isolation runbooks; test report
- [x] Pre-push history/screenshot review (no reusable credentials); XSS + cross-site-action E2E tests; CSP narrowed; F-05, F-07 fixed; npm audit 0
- [x] GitHub private repository, CI green, PR #1 merged into `main` 2026-12-09 at `89e6dc8` with owner approval; CI on `main`: run 48250298924 green
- [ ] **Owner acceptance** of Phase 0 after manual review — pending explicit confirmation (technical completion ≠ acceptance)

## Phase 0 carried forward
- Security limitations: F-02 (inline `<script>` allowed by CSP, narrowed), F-04 + F-06 deferred to Phase 8, no branch protection (PR-only process, ADR-0027), no external pen test.
- Deferred tasks: boundary lint plugin, `/dev/ui` gallery, `NumberSequence`, policy registry viewer, client-side image compression.
- Business decisions C-1…C-7: all open (table above); collected via `docs/phase-1-questionnaire-gu.md`.

## Phase 1 — Core accounting engine & configurable business setup
Plan: `docs/phase-1-plan.md` · Decision gate: `docs/phase-1-decision-gate.md`
- [x] M1 Baseline review and accounting decision gate (plan, matrix, 10 Gujarati questions)
- [ ] M2 Configurable business setup — *backend + 9-step resumable wizard at `/settings/business` done ("not decided yet" for business type and GST, draft stakeholders, CA-approval record, activation with step-up); E2E `phase1.spec.ts`. Open: real values (Q1–Q3 unresolved)*
- [ ] M3 Chart of accounts — mechanism (real-org provisioning 🛑 G1) — *backend done; creation + CA-approval record in the wizard; account list management page pending*
- [x] M4 Financial years and periods — engine + DB guards (lock/reopen audited); UI and permissions in M10/M11
- [x] M5 Central journal and posting engine — `src/modules/ledger`, migrations `20261209120000_ledger_core` + `…120100_ledger_request_hash`, ADR-0028; 21 integration + 7 unit tests (scenarios A–K)
- [ ] M6 Voucher management (owner intents 🛑 G1/G3) — *backend done (intents incl. owner reimbursement, lifecycle, approval, reverse; owner entries need confirmed stakeholders); UI pending*
- [ ] M7 Cash and bank management — *backend done; add cash/bank in the wizard; balances page pending*
- [ ] M8 Opening balances and migration foundation (activation 🛑 G6) — *source-independent staging done (sources, provenance, manual/transcribed/AI rows with review, cross-source duplicate flags, archive, overlap guard, G6-gated opening commit; `docs/migration-foundation.md`, ADR-0031); source registration in the wizard; upload/review UI pending*
- [ ] M9 Foundational financial reports — *metric functions done (`metrics/ledger.ts`, owner-wise `metrics/owners.ts`); pages and export pending*
- [ ] M10 Permissions and security review
- [ ] M11 UI/UX and localization review
- [ ] M12 Automated testing and CI verification
- [ ] M13 Documentation and Phase 1 completion report

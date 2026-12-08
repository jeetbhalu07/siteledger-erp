# Project Progress Tracker

Last updated: 2026-12-08

## Overall status
| Phase | Name | Status | Blocked by | Branch | Sign-off |
|------|------|--------|-----------|--------|---------|
| — | Planning & architecture | ✅ Done (v2) — conditionally approved | — | main | Owner conditional approval 2026-12-08 |
| 0 | Foundation | ⏳ Not started — waiting for approval of v2 plan | — | — | — |
| 1 | Configuration & ledger core | ⏸ Not started | C-1, C-4 (seed only) | — | — |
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

## Phase 0 checklist (from doc 13 §4)
- [ ] 0.1 Scaffold & lint rules
- [ ] 0.2 Tailwind/shadcn, tokens, fonts
- [ ] 0.3 i18n en/gu + vocabulary scan
- [ ] 0.4 Docker dev services
- [ ] 0.5 Prisma, withTx, decimal/date utils
- [ ] 0.6 Core schema migration + grants
- [ ] 0.7 Auth.js, Argon2id, 2FA, step-up
- [ ] 0.8 Permissions, roles, authorize/scopedWhere, defineAction
- [ ] 0.9 Audit service, viewer, hash-chain verify
- [ ] 0.10 App shell, modes, theme
- [ ] 0.11 Settings: users, roles, site access, policy viewer
- [ ] 0.12 File storage
- [ ] 0.13 pg-boss worker, health route
- [ ] 0.14 Backup/restore scripts (dev)
- [ ] 0.15 Dockerfile + prod compose + Nginx
- [ ] 0.16 CI + gitleaks
- [ ] 0.17 Seed (roles, Super Admin from env)

# Project Progress Tracker

Last updated: 2026-12-10

## Overall status
| Phase | Name | Status | Blocked by | Branch | Sign-off |
|------|------|--------|-----------|--------|---------|
| — | Planning & architecture | ✅ Done (v2) — conditionally approved | — | main | Owner conditional approval 2026-12-08 |
| 0 | Foundation | ✅ Technically complete — merged into `main` (PR #1, `89e6dc8`), CI green on `main` | — | phase-0/foundation (merged) | ⏳ Owner acceptance pending manual review |
| 1 | Configuration & ledger core | ✅ Technically complete 2026-12-09 (independent work) — real activation blocked by gates G1/G3/G4/G6 (`docs/PHASE-1-COMPLETION-REPORT.md`) | C-1, C-3, C-4, C-6 (activation only) | phase-1/accounting-engine — merged into `main` (PR #3, `b84d493`, owner-approved merge) | ⏳ Owner review; CA review of templates |
| 2 | Sites, quick entry & Rojmel | 🔄 In progress — PR 1 merged via PR #5 (`e0f3109`); PR 2 (categories, budgets, quick entry v2) merged via PR #6 (`792506a`, 2026-12-10, owner approval in writing; main CI run 48526387099 green); FU-1 fixed and merged via PR #7 (`3de03e5`, main CI run 48591391837 green); Package 3 (documents, approvals, recurring drafts) on `phase-2/attachments-approvals`, PR open, not merged | C-7 (staging only); real use also needs G1/G4 + activation | phase-2/parties-sites | — |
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
| C-7 | Hosting & key custody | ⏸ DEFERRED BY OWNER (2026-12-10). Hosting expenditure authorized: INR 0. Deployment authorization: NONE. Independent development continues. | Raise again only on a trigger (see doc 15 C-7) |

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
- Business decisions C-1…C-6: open; C-7 deferred by the owner (table above); collected via `docs/phase-1-questionnaire-gu.md`.

## Phase 1 — Core accounting engine & configurable business setup
Plan: `docs/phase-1-plan.md` · Decision gate: `docs/phase-1-decision-gate.md`
- [x] M1 Baseline review and accounting decision gate (plan, matrix, 10 Gujarati questions)
- [x] M2 Configurable business setup — backend + 9-step resumable wizard at `/settings/business` ("not decided yet" for business type and GST, draft stakeholders, CA-approval record, activation with step-up); E2E `phase1.spec.ts`. *Awaiting owner: real values (Q1–Q3)*
- [x] M3 Chart of accounts — mechanism + `/accounts` (tree, search/filters, add/change, on/off, protected built-in and mapped accounts, history). *Real-org provisioning 🛑 G1; templates awaiting CA review*
- [x] M4 Financial years and periods — engine + DB guards (lock/reopen audited); UI and permissions in M10/M11
- [x] M5 Central journal and posting engine — `src/modules/ledger`, migrations `20261209120000_ledger_core` + `…120100_ledger_request_hash`, ADR-0028; 21 integration + 7 unit tests (scenarios A–K)
- [x] M6 Voucher management — `/entries` (quick entry, drafts, approval, record, send back, cancel, undo with step-up, history, filters, advanced lines, duplicate-submit key). *Owner intents 🛑 G1/G3*
- [x] M7 Cash and bank management — `/money` (ledger-derived balances as on a date, add account, statements, transfers; bank details only for `cashbank.manage`)
- [x] M8 Opening balances and migration foundation — staging + `/imports` (upload with content sniffing, typed rows, mapping, row review, approve, archive, problems CSV). *Recording opening balances 🛑 G6*
- [x] M9 Foundational financial reports — `/reports` (cash book, bank book, entry register, month status; advanced: trial balance, general ledger, journal register, opening check, reconciliation checks) + audited CSV export; `npm run verify:ledger` (also in CI)
- [x] M10 Permissions and security review — 20 new actions in the authz matrix (267 tests); doc 11 table; site scope, step-up, export/upload hardening tested
- [x] M11 UI/UX and localization review — en/gu parity, simple-mode vocabulary scan (`acct.*`/`imports.*` advanced-only), 360/1280 × light/dark screenshots, no horizontal overflow
- [x] M12 Automated testing and CI verification — see `docs/testing/phase-1-test-report.md`
- [x] M13 Documentation and Phase 1 completion report — `docs/PHASE-1-COMPLETION-REPORT.md`, ADR-0032
- [x] Final verification — CI green (run 48343274483 on `17a17b5`), integrity review, tablet + quick-entry timing E2E, two UI bugs fixed (768 px overflow, breadcrumb label), synthetic demo org for manual review (`npm run demo:seed`)
- [ ] **Owner acceptance** of Phase 1 after manual review — pending (nothing recorded)
- [ ] CA review of chart templates — pending
- [ ] Quick-entry 10–15 s target measured with a real user — pending (system time 0.66–0.84 s measured)

## Tracked follow-ups
- [x] **FU-1 — Gujarati party-name duplicate key** — **RESOLVED**: merged via PR #7 (merge commit `3de03e5`, 2026-12-10, owner approval in writing; post-merge main CI run 48591391837 green: unit 77, integration 570, E2E 30, 0 expected failures). Found in PR 2, fixed on `phase-2/fu-1-party-name-key`. The recompute script stays dry-run by default; `--apply` is never run on real business data without the owner's authorization. `partyNameKey` now keeps vowel signs (`\p{M}`), like `categoryNameKey`. Stored keys are recomputed with `npm run db:party-keys` (dry run; `-- --apply` to write; idempotent; only `party.name_key` changes). Dev: 0 parties, nothing to change. Regression tests: unit (formerly `it.fails`) and integration (matras not duplicates; recompute updates only stale keys).
- [x] Test-database safeguard: one suite at a time on `siteledger_test` (advisory lock; docs/12 §5, CLAUDE.md) — PR 2.

## Phase 2 — Sites, quick entry & Rojmel
Plan: `docs/phase-2-plan.md` · ADRs 0033–0037 · Staging proposal (C-7): `docs/staging-proposal.md`
- [x] P2-M1 ADRs 0033–0037, doc reconciliation (doc 05 Party/Site; doc 11 matrix), staging proposal
- [x] P2-M2 Parties — `/parties` (list, search, filters; add/change with duplicate warning; several types per party; PAN and bank details encrypted, masked for viewers; GSTIN unique, nothing about GST assumed; inactive instead of delete; no opening balance)
- [x] P2-M3 Sites — `/sites` (site-scoped list, search, status filter; full site record; status lifecycle with history and reasons; CLOSED unreachable; milestones; progress history; change orders as records; photos and documents with site-scoped access; code locked once used)
- [x] P2-M4 Cost heads, categories, budgets (PR 2) — `/settings/categories` (categories and cost heads; search, filters, order, on/off; starter list added only on request, as DRAFT, mapped through account roles; approval by `category.approve`; mapping locked once used, also by DB trigger; transfers, owner money and contract revenue refused); `/sites/[id]/budget` (original + revisions with reason and date, prepare → send → approve/send back, never by the preparer (app + DB CHECK), frozen once decided (DB trigger), spent from recorded entries via the metric registry, warning levels only after the owner sets them — 80/100 % shown as suggestions)
- [x] P2-M5 Quick entry v2 (PR 2) — `/entries/quick` (money paid/received, transfer; large category buttons, recent first; site default when one site; payment-mode chips; party; date; note; draft or record per approval policy; same-day duplicate warning; repeat as a fresh draft with its own key and no approval copied; supervisors get `voucher.read/create` for drafts). Machine time 0.18 s at 360 px (E2E); the human 10–15 s target is **not** verified
- [x] P2-M6 Entry documents (Package 3) — bill/receipt photo first in quick entry, camera or file, previews, upload progress and retry; client compression (≤ 2000 px / ≈ 500 KB, orientation kept, PDFs and small photos unchanged); server removes EXIF/GPS/XMP/IPTC from every image upload and refuses malformed files; JPEG/PNG/WebP/PDF ≤ 10 MB, ≤ 20 per entry; encrypted; readable only within the entry's scope; downloads audited; removable only while a draft (DB trigger) — ADR-0039
- [x] P2-M7 Approvals and recurring drafts (Package 3) — `/settings/approvals` rules (kind, minimum amount, category, site, bill required; none seeded — owner's values); `/approvals` queue (approve, reject with reason shown to the preparer; never own entries — app + DB CHECK); approval never records; changes after approval need a new approval (fingerprint + DB freeze); `/entries/recurring` monthly/weekly templates that make **drafts only** via the worker (daily 05:15 IST) or "make due drafts now"; one draft per date (unique occurrence, locked template), pause/resume/end, failures recorded — ADR-0039
- [x] P2-M8 Rojmel day view and day close (Package 4) — `/rojmel` from the ledger only (opening, received, paid, moves between own accounts apart, expected closing per account and for cash/bank; spending by category = expense lines only; drafts/pending listed apart, in no total; site filter; finance readers see all accounts, others only the cash they hold); day-end cash count with expected-at-submit fingerprint, exact difference, required explanation, photos, one live count per day (also concurrent), stale refusal, review by someone else, reopen with reason, append-only; back-dated entries/reversals flag the count (N10); locked month: no count/reopen; **record only, nothing posted (N9)**; `/rojmel/closes` — ADR-0040
- [x] P2-M9 Supervisor cash (Package 4) — `/rojmel/custody`: one cash account per supervisor (policy `cash.custody`, default on), holder fixed (DB), give/return cash as transfers pre-filled in quick entry, only the holder (or a user on every site) can use it, summary of given/returned/paid/received/spending by site/last count from the ledger; home-screen balance moves to P2-M11 — ADR-0037
- [x] P2-M10 Offline drafts (Package 5) — threat model first (ADR-0041); IndexedDB queue per person and organization (entries, photos, unfinished form, own-device form choices); service worker caching only the cookie-less offline page and static files; web manifest; sync while the app is open (start, reconnect, tab shown, every 30 s while waiting, "Send now"), one tab at a time (Web Locks); `/api/offline/sync` → drafts only, exactly once per submission id (also after a lost answer, a repeat, a crash, concurrent tabs), conflicting resend refused (fingerprint), owner mismatch refused, everything re-checked; repeat-safe photo uploads (upload id); `/entries/offline` lists (attention / waiting / sent) with reasons, fix, save anyway, delete; sign-out asks before deleting unsent entries; session expiry keeps them for the same person. Browser emulation only — real devices pending C-7
- [ ] P2-M11 Site overview v1 and dashboard (PR 6)
- [ ] P2-M12 Reports (PR 6)
- [~] P2-M13 Permissions — PR 1 (12 actions) + PR 2 (13 actions) + Package 3 (7 actions) + Package 4 (5 actions) + Package 5 (1 action) in the matrix × 6 roles; continues per PR
- [~] P2-M14 UI/UX — PR 1, PR 2, Package 3 and Package 4 screens at 360/768/1280, en/gu, light/dark (`docs/screenshots/phase-2/`, Package 4: 41–47, Package 5: 48–55); native Gujarati proofread, manual accessibility review and moderated timing pending
- [ ] P2-M15 Staging — ⏸ C-7 deferred by the owner (₹0, no deployment). Proposal and read-only VPS audit checklist ready (`docs/staging-proposal.md`). Pending until C-7 is approved:
  - [ ] staging provisioning
  - [ ] public/staging HTTPS
  - [ ] offline sync on real devices
  - [ ] supervisor phone tests at sites
  - [ ] staging backup/restore drills
  - [ ] external monitoring
  - [ ] deployment-specific security validation
- [ ] P2-M16 Test report, completion report


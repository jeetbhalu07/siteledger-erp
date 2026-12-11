# Phase 2 plan — Sites, quick entry and daily Rojmel

Status: **PLAN ONLY — not started.** Implementation needs the owner's explicit approval. Written 2026-12-10, after Phase 1 was merged into `main` (`b84d493`).
Binding sources:
- doc 13 §3 Phase 2 and §5 acceptance criteria (roadmap);
- doc 08 §3.1, §4 and §5 (money rules);
- doc 05 (schema);
- doc 10 §2 (quick entry and sitemap);
- doc 11 (security);
- doc 15 (decisions);
- ADRs 0007, 0008, 0011, 0012, 0013, 0020 and 0028–0032.

## 0. Scope reconciliation (requested scope vs. roadmap)

| Requested | Roadmap phase | Plan for Phase 2 |
|---|---|---|
| Site management | 2 | **In.** Full site record, status, client (party), contract details, dates, supervisors, documents and photos |
| Site 360-degree dashboard | 7 (full); 2 ("first Simple dashboard") | **Partly in: "Site overview" v1.** Info, money in/out, spending by cost head vs budget, cash given to supervisor, recent entries, documents. **Out (Phase 7):** profit, ETC/EAC, projected profit, overhead allocation, closure. These depend on billing (Phase 6) and C-2 |
| Daily Rojmel | 2 | **In.** Day view per cash/bank account with opening, entries and closing; day close with counted cash; differences recorded |
| Site-wise income and expenses | 2 (dimension); 7 (P&L) | **In as money movements, not profit.** Site-tagged money in/out by category and head. Under doc 08 §4 rule 6, money received from a client before billing is **not revenue**, so the screen says "received", never "income/profit". Site P&L stays in Phase 7 |
| Site budgets and contract details | 2 (budget lines, milestones, progress) | **In.** Contract value and change orders (record only), budget per cost head, milestones, progress %. "Budget used %" is a metric-registry figure; its warning threshold is N4 (wizard asks). Variance analysis stays in Phase 7 |
| Daily and monthly reports | 2 (daily Rojmel report); 7 (catalogue) | **In:** daily Rojmel report; monthly site money summary; monthly category summary. Print, PDF and Excel must match the screen (parity tests). Other periods and dimensions stay in Phase 7 |
| Bill and receipt attachments | 2 (snap bill) | **In.** Camera capture, client-side compression, EXIF stripped except the date, encrypted storage (ADR-0020), attach to an entry or start an entry from a photo |
| Offline entry and synchronization | 2 | **In for quick entries only** (ADR-0013): IndexedDB draft queue, the existing `clientKey` as the idempotency key, sync exactly once. Full offline for every screen is post-MVP |
| Site-level permissions | 0 (mechanism) / 2 | **In.** `site.*` permissions, supervisor scope on every query, action and file, plus authz matrix rows |
| Integration with the accounting engine | 1 | **In.** Quick entries stay voucher intents and post only through `src/modules/ledger` (ADR-0028). New intents are policy-gated |
| Gujarati/English mobile-first UI | all | **In.** 360 px first; Simple vocabulary scan; en/gu parity |
| Parties, categories, recurring, approvals, supervisor imprest, duplicate guard, recent/favourites | 2 | **In** (roadmap items not listed in the request) |
| Staging environment | 2 | **C-7 deferred by the owner (2026-12-10): ₹0, no deployment** (§3) |

## 1. Architecture decisions to record (ADRs, before coding)
1. **ADR-0033: Rojmel entry = voucher.** doc 05 sketches a separate `RojmelEntry`. Phase 1 already has the `Voucher` source document with intents, a lifecycle, approval, `clientKey` and site lines. Proposal:
   - extend `Voucher` with `categoryId`, `partyId`, `personResponsibleId`, `paymentMode` and `paidVia` (`paidByOwnerId` stays gated by G3);
   - use voucher lists as the Rojmel register;
   - do **not** add a second source-document table. That avoids two write paths and keeps doc 08 §4 rule 9 (one posting per source document).
   - Update doc 05 in the same commit.
2. **ADR-0034: Categories map to account roles and cost heads, never to codes.**
   - `ExpenseCategory` (en/gu, icon, direction, account role, cost head, requires site, sort, active) and `CostHead` are per organization.
   - The suggested starter list is shown in the setup wizard **for confirmation**. It is not seeded silently; the CLAUDE.md "no business constants" rule applies.
3. **ADR-0035: Offline queue.** Service worker plus IndexedDB queue for quick-entry drafts only:
   - each item carries `clientKey`, payload, created-at and the user id;
   - server-side `saveEntryAction` stays the single path, so re-sending is idempotent;
   - a rejection (locked month, closed site, permission removed, validation) comes back with its reason and stays in a visible "needs attention" list, never silently dropped;
   - the queue is per user and cleared on sign-out; it holds no secrets or session tokens;
   - expired sessions keep the queue until the same user signs in again.
4. **ADR-0036: Report rendering.** Daily and monthly PDF and Excel.
   - `exceljs` was rejected (ADR-0031: `unzipper` advisory). Excel output uses a minimal XLSX writer over `fflate` (already a dependency), or CSV only. PDF uses `@react-pdf/renderer` **if** it passes `npm run audit:check` and the Trivy gate; otherwise print-to-PDF from a print stylesheet.
   - Every figure comes from the metric registry. Parity tests compare screen, PDF and Excel.
5. **ADR-0037: Supervisor imprest.** One cash account per supervisor (doc 15 #9, safe default, can be turned off). "Give cash to supervisor" is a `TRANSFER` (no profit effect). The supervisor's spending is `MONEY_OUT` from their imprest account. Day close per imprest account.

## 2. Work breakdown (milestones)

| # | Milestone | Content | Main tables / modules |
|---|---|---|---|
| P2-M1 | Plan, ADRs 0033–0037, gate check | This plan reviewed; ADRs; doc 05/08/10/11 reconciled | docs |
| P2-M2 | Parties | Clients, suppliers, contractors, others; en/gu names, phone, GSTIN/PAN (PAN encrypted), bank details (encrypted); duplicate-name warning; no opening balances (G6) | `party`, `src/modules/parties` |
| P2-M3 | Sites | Full site record (client party, type, address, contract value, start/end dates, status, supervisors, retention % as a record only), change orders (record only), milestones, progress, site documents/photos; status transitions with audit; `site.read/create/manage` permissions | `site` (extended), `site_change_order`, `site_milestone`, `site_progress`, `site_document`, `src/modules/sites` |
| P2-M4 | Cost heads, categories, budgets | Per-organization cost heads and categories (wizard step to confirm the starter list), budget per site × cost head, budget history (audited) | `cost_head`, `expense_category`, `site_budget_line`, `category_usage` |
| P2-M5 | Quick entry v2 | Category chips (the user's 8 most-used), site default (last or own site), paid-by chips (cash/bank/imprest; owner chip hidden until G3), duplicate guard (N5 window, policy), recent and ⭐ repeat, "same as yesterday", photo first or attach; posting via existing intents with category → role/cost-head resolution; doc 10 §2 updated | `voucher` (extended), `src/features/accounting`, `src/modules/vouchers` |
| P2-M6 | Attachments | Camera capture, client-side compression (≤ 500 KB, ≤ 2000 px), EXIF strip, MIME/magic-byte checks, size limits, encrypted storage, per-site authorization on download, audit | `attachment` (exists), `src/server/files` |
| P2-M7 | Approvals and recurring | Approval rules by amount/category/site/role (values from setup; until set, nothing needs approval except reversals and closures — doc 15 #12); never your own; recurring templates create **drafts** only | `approval_rule`, `recurring_template` |
| P2-M8 | Rojmel day view and day close | Per account and date: opening, entries, closing (metric registry); day close with counted amount and difference; a difference is **recorded and shown**. Any adjustment is a normal entry needing approval (no automatic posting, no assumed account) | `cash_day_close`, `metrics/rojmel.ts` |
| P2-M9 | Supervisor imprest | Imprest accounts per supervisor (policy on/off), give cash, spend, day close, imprest balance on the supervisor's home | `account` (custodian), policy `cash.custody` (implemented 2026-12-11; the home-screen balance moves to P2-M11) |
| P2-M10 | Offline drafts | Service worker, web manifest, IndexedDB queue, sync on reconnect, "waiting to send" and "needs attention" lists, conflict reasons | `src/lib/offline`, `public/sw.js` — **built in Package 5 (ADR-0041)**; real-device test pending C-7 |
| P2-M11 | Site overview and Simple dashboard | Site overview v1 (§0) and home dashboard: today's cash, money out today/this month, pending approvals, sites over the budget threshold, my imprest balance | `metrics/sites.ts` |
| P2-M12 | Reports | Daily Rojmel report; monthly site money summary; monthly category summary; print/PDF/Excel; audit on export | `/reports/*`, `src/lib/xlsx`, PDF renderer |
| P2-M13 | Permissions and security review | Matrix rows for every new action; site-scope tests for queries, files, reports and the offline sync endpoint | `tests/integration/authz-matrix.test.ts` |
| P2-M14 | UI/UX, localization, usability | 360/768/1280 × en/gu × light/dark screenshots; vocabulary scan; Gujarati proofread (owner); **moderated quick-entry timing** | E2E, docs |
| P2-M15 | Staging environment | Per doc 14 §3 **once C-7 is decided**: host, domain, TLS, backups and keys, CI deploy on approval | deferred (C-7 deferred by owner) |
| P2-M16 | Tests, docs, completion report | Test report, HANDOVER, PROGRESS, PHASE-2 report | docs |

Order: M1 → M2 → M3 → M4 → M5 → M6 → M7 → M8 → M9 → M10 → M11 → M12. M13 and M14 run throughout, M15 when C-7 is decided, M16 at the end.

## 3. Dependencies on C-7 (hosting) — explicit list

> **C-7 status (2026-12-10): DEFERRED BY OWNER.** Hosting expenditure authorized: INR 0. Deployment authorization: NONE. Independent development continues; offline behaviour is developed and tested locally (localhost counts as a secure context), without weakening browser security. The tasks marked "Yes" below stay pending. C-7 is raised again only on a trigger listed in doc 15 C-7.

| Task | Depends on C-7? | Why / what can be done without it |
|---|---|---|
| P2-M15 staging environment (VM, domain, TLS, backups, key custody, deploy pipeline) | **Yes, fully blocked** | Needs the host choice, domain and the person holding server and backup keys |
| Offline sync **field test on real phones** (PWA install, service worker over HTTPS, flaky mobile network) | **Yes** | Service workers need HTTPS except on `localhost`. All logic is built and tested locally (Playwright offline emulation); real-device testing needs staging |
| Moderated quick-entry usability test (doc 13 §5 Phase 2 criterion 1: median ≤ 15 s) on supervisors' own phones at a site | **Yes** (practically) | Can be done on the owner's laptop at localhost, but a test on site phones needs staging. Machine-time ≤ 5 s is measured in CI without C-7 |
| Photo upload under real mobile bandwidth; S3 bucket choice and region | **Partly** | The local encrypted file store works now. Choosing S3 versus the server's disk depends on the host |
| Nightly E2E and restore drill on staging (doc 14 §3) | **Yes** | CI already runs E2E; the staging drill waits for staging |
| Everything else (M1–M14, M16) | No | Built and verified locally and in CI |

## 4. Other decisions and dependencies

| Item | Status | Effect on Phase 2 |
|---|---|---|
| **G1** (C-1 legal structure, owners; CA approval of the chart) | 🛑 open | **The contractor's organization cannot record any entry** until G1, G4 and activation exist. Phase 2 screens work for master data (sites, parties, budgets, categories) and **drafts** in the real organization; recording is verified on synthetic organizations only. Real use of the Rojmel needs these decisions |
| G3 (C-3 owner-paid expense) | 🛑 open | "Owner paid" chip and owner entries stay hidden or disabled |
| G4 (C-4 GST) | 🛑 open | Party GSTIN is stored as data only; no tax lines in quick entry |
| C-2 revenue / WIP | 🛑 open (CA) | No revenue in Phase 2. Client money received before billing is a client advance (doc 08 §4 rule 6), shown as "received" |
| G6 (C-6 opening balances) | 🛑 open | No party or site opening balances; imprest starts at zero |
| Category and cost-head list | ⚙️ needs owner confirmation | Starter list shown in the wizard; nothing used silently |
| Approval rule values (#12) | ⚙️ safe default | Off until set; reversals and month reopen keep step-up |
| N4 budget warning % | ⚙️ wizard asks (80 % suggested) | No warning until confirmed |
| N5 duplicate window | ⚙️ safe default 10 min | Stored as a policy, editable |
| N6 week start | ⚙️ wizard asks | Only if weekly views are added; monthly reports don't need it |
| #9 imprest on/off | ⚙️ safe default on | Owner can turn it off |
| #22 Gujarati digits | ⚙️ Latin by default | Per-user toggle |
| Day-close difference treatment | ⚙️ **new question** | Recorded only. Whether to post shortages/excess to a dedicated account is a CA question, added to doc 15 |
| PDF library | technical | Must pass audit and Trivy (ADR-0036) |

## 5. Security requirements
- Every new action uses `defineAction` and is in the authz matrix (6 roles). Every site query uses `scopedWhere(ctx)`. Supervisors see and post only to assigned sites; an entry with no site is hidden from site-limited users.
- Files:
  - download authorization checks the owning entry's or site's scope;
  - same-origin uploads;
  - MIME and magic-byte checks, size limits and rate limits;
  - EXIF stripped (GPS removed) except the date;
  - encrypted at rest; download URLs expire in 5 minutes when S3 is used.
- Offline:
  - the queue holds no credentials and is cleared on sign-out, and the user is told that unsent drafts will be lost if they sign out;
  - the server re-validates everything (`clientKey` replay → same entry);
  - the CSRF/origin check applies to the sync path;
  - sync is rate-limited.
- Parties: PAN and bank details are encrypted (app-level AES-256-GCM, existing crypto) and masked for users without `party.manage`.
- Exports and reports: per-report permission, audit `report.export`, CSV/Excel formula guard (`src/lib/csv.ts`), no-store.
- Site status changes and budget changes are audited. Closing a site is Phase 7.
- Personal-book data never appears; the owner chip stays gated.
- Dependency gate: new packages (PDF, service-worker tooling) must pass `npm run audit:check` and the Trivy HIGH/CRITICAL gate, with no allowlist additions without owner approval.

## 6. Acceptance tests (doc 13 §5 Phase 2, plus additions)

| # | Criterion | Test |
|---|---|---|
| 1 | A supervisor on a 360 px viewport completes "Money out" in ≤ 5 s machine time | Playwright timing (CI) |
| 1b | Moderated test median ≤ 15 s | **Manual, on real users** (needs the owner; real phones need C-7) |
| 2 | An entry created offline syncs exactly once after reconnect, also after a repeated sync and a crash mid-sync | Playwright offline emulation + integration (`clientKey`) |
| 3 | Simple screens pass the vocabulary scan in en and gu | unit (existing scan) |
| 4 | Approval rules route correctly; nobody approves their own entry | integration + E2E |
| 5 | Rojmel day view opening/closing = cash book; day close records the difference | integration (metric parity) + E2E |
| 6 | A supervisor cannot see or post to unassigned sites, entries or files | authz matrix + integration |
| 7 | Daily Rojmel PDF/Excel = screen figures | parity test |
| 8 | Category → role/cost-head resolution posts correct lines, with no hardcoded codes | reconciliation test per category kind (CLAUDE.md: one per new posting template) |
| 9 | Site money in/out and budget-used figures = ledger by site dimension | metric parity test |
| 10 | Duplicate guard warns within the policy window and never blocks silently | integration + E2E |
| 11 | Recurring templates create drafts only, never postings | integration |
| 12 | Imprest: give cash = no profit effect; spending reduces imprest; day close per imprest | reconciliation test |
| 13 | Uploaded photos lose GPS EXIF; a wrong type or oversize is rejected; another site's file is refused | integration + E2E |
| 14 | `verify:ledger` passes after all suites | CI |
| 15 | 360/768/1280 × en/gu × light/dark: no overflow, one `h1`, screenshots | E2E |

## 7. Estimate and order of delivery
- Roadmap estimate: 2.5 weeks. With the added scope (site overview v1, monthly reports, imprest), about **3–3.5 weeks** of sessions.
- Delivered as small PRs into `main`, each with green CI and the owner's written approval:
  1. parties and sites;
  2. categories, budgets and quick entry v2;
  3. attachments and approvals;
  4. Rojmel, day close and imprest;
  5. offline;
  6. overview, dashboard and reports.
- Branches follow `phase-2/<topic>`.

## 8. What the owner needs to provide for Phase 2
1. **Approval to start Phase 2.**
2. **C-7:** hosting choice, domain, and who holds the server and backup keys (for staging).
3. The list of sites and supervisors to use as **real master data**, optional. Synthetic data is used until then.
4. Confirm or edit the starter category and cost-head list when the wizard shows it.
5. Approval-rule values (or "none yet"), and N4.
6. The CA's answer on how day-close cash differences should be treated (recorded only until then).
7. Time with one or two supervisors for the moderated quick-entry test.

Still open from Phase 1 (they don't block building Phase 2, but block real use): Q1–Q10 (gates G1–G6), CA review of the chart templates, owner acceptance of Phases 0 and 1, the Gujarati proofread and the accessibility review.

## 9. Implementation notes and discrepancies (recorded during implementation)

Where the owner's Phase 2 authorization brief (2026-12-10) and this plan differ, the approved architecture was followed and the difference is listed here.

| # | Brief says | Implemented | Why |
|---|---|---|---|
| D1 | Site states "draft, active, on hold, completed" | `UPCOMING` (shown as "Not started"; the draft state), `ACTIVE`, `ON_HOLD`, `COMPLETED`. `CLOSED` exists in the schema but is unreachable (DB trigger) | Roadmap/doc 05 enum; financial closure is Phase 7 with a frozen closure report. "Work completed" is not financial closure |
| D2 | "Do not allow deletion of sites with financial history" | Sites (and parties) are **never** deleted (DB guard trigger); they change status or become inactive | Stricter: references from photos, history and future entries stay valid; simpler to audit |
| D3 | "Assigned supervisor" and "assigned staff" | One primary supervisor per site (`supervisor_membership_id`, who is given site access automatically) + staff = everyone with site access (`membership_site`, managed under Users) | Reuses the existing site-scope mechanism; no second assignment table |
| D4 | Not in the brief | Change orders (extra/less work) as **records only** | Listed in plan P2-M3; nothing is billed or posted from them (billing is Phase 6) |
| D5 | Site contract amount | Recorded on the site, labelled "not money received or earned"; **hidden from supervisors** (shown only with `site.manage` or `reports.finance.read`) | Contract value is commercial information; it is not revenue (doc 08 §4 rule 6) |
| D6 | Party "tax details where applicable" | GSTIN (format check, unique per organization) and PAN (encrypted) recorded as given; nothing about GST is assumed or posted | C-4 (GST status) is open |
| D7 | Site photo compression | Site photos are accepted up to 8 MB without client-side compression in PR 1 | Compression, EXIF strip and camera-first capture are P2-M6 (PR 3) and will apply to site photos too |
| D8 | Starter categories in the setup wizard (ADR-0034) | The starter list is offered on `/settings/categories` ("Add starter list"), not as a wizard step | The wizard is a Phase 1 gate flow; categories can be prepared any time, and nothing is created until the user picks |
| D9 | Duplicate-entry warning window N5 (10 minutes) | The quick-entry warning compares the same business date, amount, site, party and category/account. No time window is used | N5 is an owner decision; a same-day comparison needs no constant. Becomes a policy when N5 is decided |
| D10 | Supervisors record cash spending (quick entry) | Supervisors get `voucher.read` and `voucher.create` (their own sites only). They save drafts; recording follows `voucher.post` and the approval policy | Needed for site quick entry; no posting right is added |
| D11 | Budget approval workflow | Never by the person who prepared it (app check + DB CHECK). A sole owner who prepares a budget needs a second approver (another owner or super admin) | Segregation of duties, same as entry approvals |
| D12 | Client receipts category | "Advance from client" maps to the CLIENT_ADVANCE role; the site is kept on the entry (`voucher.site_id`), not on the advance line. No revenue category exists | Contract revenue comes only from bills (doc 08 §4 rule 6) |
| D13 | Restricted categories | `restricted` = office only: offered only to users who see all sites | Simple rule; no extra permission needed |
| D14 | Budget warning thresholds (N4) | Policy `budget.warningThresholds` (OWNER_DECISION). Until it is set, no warning is shown; 80 %/100 % are displayed as suggestions only | Brief: suggestions are not activated without approval |
| D15 | Repeat a recent entry | Only finished (recorded or waiting for approval) entries can be repeated; a repeat is a new draft dated today with its own key, `repeat_of_id` for provenance, and no approval copied | Drafts are edited, not repeated |
| D16 | Approval rules "by amount, category, site, role" | Rules match kind, minimum amount, category and site. "Role" = who may approve: the `voucher.approve` permission, not a rule condition | Approver rights already come from roles; a role column would duplicate them |
| D17 | Approval thresholds | **No rules are seeded and no amount is suggested.** Tests use synthetic rules (e.g. "material from ₹1,000", test data only) | Doc 15 #12: the values are the owner's decision |
| D18 | Client-side compression "preserving legally required originals" | Photos over ≈ 500 KB or 2000 px are re-encoded as JPEG; PDFs and small photos are uploaded unchanged. The server removes location/camera metadata from all images but keeps orientation and capture time | A PDF bill is the legal original and is never altered; a phone photo of a paper bill is evidence, re-encoded to stay readable on site connections |
| D19 | Approval history | Shown in the entry's history (sent, approved, sent back with reason, recorded) from the audit log; no separate approval table | One source of truth (audit log) |
| D20 | Recurring "retry" | The daily job retries through pg-boss; a date that fails is stored as FAILED with its reason and is not retried automatically (the template continues with the next date). The preparer can fix the template and make due drafts again | Avoids repeated failing drafts; failures stay visible |

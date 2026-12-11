# 15 — Open Questions & Decision Register

Version 2 (2026-12-08). Each of the original 23 questions is classified:

- **✅ Confirmed** — the owner has decided; this is now a requirement.
- **⚙️ Safe default** — a configurable default. Changing it later is reversible and does not rewrite posted history (or it is presentation/reporting only).
- **🛑 Critical** — an accounting, legal or business decision that is hard to reverse. **It must be answered before the phase named in the "Needed by" column.** The system will not silently assume an answer.

## Classification of the original 23 questions

| # | Question | Class | Resolution / default | Needed by |
|---|---------|-------|---------------------|-----------|
| 1 | One business or several? | ✅ Confirmed | Single company; `companyId` everywhere for future multi-company | — |
| 2 | Legal structure | ✅ mechanism / 🛑 **actual value** | Configurable (proprietorship, partnership, LLP, Pvt Ltd). **Which one this business is, and the owner details, are critical** — see C-1 | Phase 1 |
| 3 | Revenue recognition | ✅ default / 🛑 **WIP & statutory policy** | Invoice/RA-bill based is confirmed. **Whether to enable period-end WIP/unbilled accrual and how to satisfy AS 7 / ICDS-III** — see C-2 | Phase 6 (billing); policy key reserved in Phase 1 |
| 4 | GST registration and rates | ✅ optional / 🛑 **actual status** | GST is optional. **Actual registration type (none / regular / composition), GSTIN and state** — see C-4 | Phase 1 (CoA) |
| 5 | TDS | ✅ optional → ⚙️ Safe default | Off until configured; sections are configurable | Phase 5 |
| 6 | Retention money | ⚙️ Safe default | Supported per contract/site; 0% unless set | Phase 6 |
| 7 | Direct vs thekedar labour | ✅ Confirmed | Both; thekedar modes: labour supply and work contract | — |
| 8 | OT / half-day / standard hours | ✅ Confirmed (configurable) / ⚙️ values | Rule sets; seed values are entered in the setup wizard and **shown for confirmation**, never used silently | Phase 4 |
| 9 | Supervisor imprest cash | ⚙️ Safe default | Yes, one cash account per supervisor, can be turned off (policy `cash.custody`; implemented Package 4, ADR-0037/0040) | Phase 2 |
| 10 | Salaried staff / PF-ESI | ✅ Monthly wage type confirmed / ⚙️ PF-ESI out of scope | Monthly wage type in MVP; statutory payroll on the backlog | — |
| 11 | Material flow and stock counts | ⚙️ Safe default | Both routes (store and direct to site); consumption either entered or derived from a count | Phase 5 |
| 12 | Approval limits | ⚙️ Safe default | Rule-based, values set in setup; until then, nothing requires approval except reversals and closures. **Mechanism built (Package 3, `/settings/approvals`); no rules seeded — amounts, categories, sites and the bill requirement remain the owner's decision** | Phase 2 |
| 13 | Overhead allocation method | ⚙️ Safe default | Reporting overlay only (no postings) → DIRECT_COST default, switchable at any time | Phase 8 |
| 14 | Go-live date and opening balances | 🛑 Critical (business) | See C-6 | Before go-live (Phase 10); import format in Phase 1 |
| 15 | CA / Tally export | ⚙️ Safe default | Excel exports in the MVP; Tally XML on the backlog. **Recommended: a CA review of the CoA templates** (C-1) | Phase 1 review |
| 16 | Owner personal expenses | ✅ Confirmed | Every owner rupee tracked; personal spending goes to an optional owner personal book, isolated from business books | — |
| 17 | Scale | ⚙️ Safe default | Sized for 15 users, 10 active sites and 300 workers; scales vertically | — |
| 18 | Connectivity / offline | ⚙️ Safe default → **in MVP** | Offline drafts and an idempotent sync queue for quick entries and attendance | Phase 2 |
| 19 | Hosting | 🛑 Critical (operational, not accounting) — **deferred by owner 2026-12-10** | See C-7 | Before staging (Phase 2) |
| 20 | Domain and email | ⚙️ Safe default | Admin password reset; SMTP optional | Phase 10 |
| 21 | WhatsApp / SMS notifications | ⚙️ Safe default | In-app only; WhatsApp on the backlog | — |
| 22 | Gujarati digits | ⚙️ Safe default | Latin digits by default; per-user toggle | — |
| 23 | Branding | ⚙️ Safe default | Placeholder name and logo can be changed in Settings; **needed before** the first PDFs are shown to clients | Phase 6 |

## 🛑 Remaining critical decisions (owner + CA)

Owner questionnaire (simple Gujarati, with examples and suggested defaults): `docs/phase-1-questionnaire-gu.md` (2026-12-09). Answers are recorded here.
Phase 1 decision matrix and the 10 minimum questions: `docs/phase-1-decision-gate.md`; gates G1–G6 control what stays switched off.

### C-1. Legal structure and owners — needed before Phase 1 seeds the chart of accounts
a. What is the legal form today: proprietorship, partnership, LLP or Pvt Ltd?
b. Names of the owners/partners/directors, and the profit-sharing ratio (partnership/LLP).
c. Partnership: are capital accounts **fixed or fluctuating**? Does the deed provide **interest on capital / partner remuneration**?
d. Pvt Ltd: when a director takes money out or the company pays a director's personal bill, how should it be classified — remuneration, reimbursement or loan? (Loans to directors are restricted under Companies Act s.185.) Is director money brought in a loan or share capital?
e. Will the CA review and approve the generated chart of accounts template?

### C-2. Revenue recognition, WIP and statutory compliance — needed before Phase 6 (the policy switch is built in Phase 1)
a. Do your CA's statutory accounts or tax computations use **percentage-of-completion** (AS 7 / ICDS-III)? If yes, should the app post month-end or year-end **unbilled-revenue (WIP) accruals** that reverse automatically, or should it only show them as management figures?
b. How is progress % certified: milestone weights, an engineer's certificate, or the owner's estimate?
c. Should an expected loss on a contract be provided for immediately when the projection turns negative?

### C-3. Owner-paid business expenses — needed before Phase 3
When an owner pays a business expense from personal money, should the business **owe that money back to the owner** (proposed default: "payable to owner", which matches your requirement "outstanding amount payable to each owner"), or should it count as **additional capital**? This can be set per owner. P&L is the same either way; the balance sheet differs.

### C-4. GST status — needed before Phase 1 seeds tax accounts
a. Registration type: none / regular / composition. GSTIN and state.
b. Usual output rates for your works contracts; whether input credit is normally claimed on material.
c. Any reverse-charge purchases (e.g., from unregistered suppliers / GTA transport)?

### C-5. Thekedar commission model — needed before Phase 4
Are labour-supply thekedars paid (a) the workers' wages plus a commission per worker-day, (b) a percentage, (c) a different all-in daily rate per worker, or (d) a lump sum? (All four are supported; the question is which ones to seed and show in Simple mode.)

### C-6. Go-live and opening balances — needed before Phase 10 (template in Phase 1)
Go-live date (preferably the start of a month or FY); which running sites to migrate; opening balances for cash, bank, clients, suppliers, workers' advances and pending wages, owner capital/current accounts and site stock; historical costs of running sites (summarised per cost head) so site profit stays meaningful.

### C-7. Hosting — needed before the staging environment (Phase 2)
Indian VPS, AWS Mumbai, or an office machine? Who holds the server and backup encryption keys? Domain name?

**Status (2026-12-10): DEFERRED BY OWNER.** Hosting expenditure authorized: INR 0. Deployment authorization: NONE. Independent development continues.
- Nothing is purchased, provisioned, connected to or deployed: no VPS, domain, DNS change, cloud resource, paid storage or external database.
- Hosting-dependent work stays pending (`docs/PROGRESS.md` P2-M15): staging provisioning, public/staging HTTPS, offline sync on real devices, supervisor phone tests at sites, staging backup/restore drills, external monitoring, deployment-specific security validation.
- Deployment readiness is kept: environment config, CI-built images, migrations, backup docs, storage abstraction, HTTPS compatibility, secure sessions, tenant isolation, health checks.
- Raise C-7 again **only** when: real-device HTTPS testing becomes necessary; staging acceptance testing is ready; hosting is the only remaining blocker; or the owner asks. Do not ask during unrelated development.
- The existing VPS may be assessed later only with the owner's approval, using the read-only checklist in `docs/staging-proposal.md`.

## New items raised in the architecture review (classified)
| # | Item | Class | Default |
|---|-----|-------|---------|
| N1 | Holidays & weekly off — paid or unpaid, worked-holiday multiplier | ⚙️ (rule set values confirmed in setup) | No assumption; wizard asks |
| N2 | Monthly wage pro-rata basis (calendar days / 26 / 30) | ⚙️ | Wizard asks |
| N3 | Estimate-to-complete method for projected profit | ⚙️ (reporting only) | Budget-remaining |
| N4 | Budget warning threshold | ⚙️ | Wizard asks; 80% suggested |
| N5 | Duplicate-entry warning window | ⚙️ | 10 minutes |
| N6 | Week start day for weekly reports and wage runs | ⚙️ | Wizard asks |
| N7 | Negative stock allowed? | ⚙️ | Not allowed |
| N8 | Owner personal book on by default? | ⚙️ | Off; each owner turns it on |
| N9 | Day-close cash difference (counted ≠ system): only record it, or also post it to a shortage/excess account? | ⚙️ CA (Phase 2) | Record and show only; any correction is a normal entry with approval. No account is assumed. **Implemented record-only (ADR-0040, 2026-12-11); still open for the CA** |
| N10 | Entries back-dated (or reversals dated) into a day whose cash was already counted: block them, or allow and flag? | ⚙️ Owner/CA | Allow (the month lock is the only posting lock); the count shows "changed after count", cannot be reviewed, and must be reopened and counted again (ADR-0040) |

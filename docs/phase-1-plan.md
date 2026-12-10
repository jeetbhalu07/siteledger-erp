# Phase 1 — Core accounting engine & configurable business setup: implementation plan

Version 1 (2026-12-09). Branch `phase-1/accounting-engine`. Owner brief: "PHASE 1 — CORE ACCOUNTING ENGINE & CONFIGURABLE BUSINESS SETUP" (2026-12-09).
Decision dependencies: `docs/phase-1-decision-gate.md`.

## 0. Baseline (verified 2026-12-09)
- `main` = `89e6dc8` (PR #1). CI on `main`: run 48250298924 green. PR #2 (sign-off docs) open; this branch starts from it so the docs don't conflict.
- **Phase 0 owner acceptance is still pending.** It is not recorded. Phase 1 work started on the owner's instruction of 2026-12-09.
- Existing foundation used as is:
  - `defineAction`, the permission registry and system roles;
  - RLS via `withTenantTx` (`app.org_id`) and the audit chain (`recordAudit`);
  - `PolicySetting` (effective-dated, `lockedAt`), `Attachment`, `Site`, `Organization`.
- Phase 0 has no ledger tables. Phase 1 adds them.

### 0.1 Branch dependency on PR #2 (sign-off docs)
- `phase-1/accounting-engine` was branched from `phase-0/signoff-docs` (commit `9aa0fce`, PR #2, documentation only), so Phase 1 docs build on the sign-off record without conflicts.
- **If PR #2 is merged first** (expected): merge `main` into `phase-1/accounting-engine` (a normal merge, no rebase or force-push). The Phase 1 PR diff against `main` then contains only Phase 1 commits.
- **If PR #2 is closed unmerged:** revert `9aa0fce` on the Phase 1 branch (or re-apply only the docs the owner keeps) before opening the Phase 1 PR, so it contains only intended Phase 1 changes.
- **The Phase 1 PR is not opened while PR #2 is unresolved.** In the meantime CI runs on every push to the branch (`phase-*/**`).

## 1. Reconciliation of the brief with the approved architecture
| Brief | Approved architecture (binding) | Resolution |
|---|---|---|
| "One central accounting engine" | ADR-0002/0004/0008: `src/modules/ledger` `postVoucher()`, immutable entries, intents → posting templates → `AccountRoleMap` | Same design. No other module writes journal tables (DB grants + lint boundary). |
| Integer minor units *or* decimal | CLAUDE.md: `Prisma.Decimal` / `NUMERIC(18,2)` | Decimal, HALF_UP at line level (doc 08 §11). |
| Organization = tenant | Schema uses `organization` (`Company` in doc 05 is renamed, Phase 0 deviation) | `organization_id` + RLS on every new table, composite `(organization_id, id)` FKs. |
| Voucher lifecycle Draft → Pending → Approved → Posted → Reversed | Doc 05: `JournalEntry` status POSTED/REVERSED only | New `voucher` document table carries the lifecycle. A journal entry exists only once a voucher is posted. Drafts never touch the ledger. |
| "Pending approval where required" | Q12: nothing needs approval until the rules are configured, except reversals and closures | Approval rule is a policy (`approval.voucher`); default = none required. Reversal always needs `ledger.voucher.reverse` + step-up. |
| Legal-form templates "approved" | Roadmap AC2: CoA snapshot tests **reviewed by the CA** | Templates are built and snapshot-tested. Provisioning a real org requires C-1 + CA sign-off (gate G1). |
| Historical migration A/B/C | C-6: strategy depends on the actual source data | Phase 1 builds the staging/validation/dry-run pipeline + templates only. Activating a strategy is gate G6. |
| Personal books | ADR-0010: `Book` per owner, never in business reports | `book` table + `trg_book_consistency`. Personal-book UI is deferred to its roadmap phase (Phase 3). |
| Business setup wizard | Existing `/setup` = first-login account setup (password + 2FA) | New wizard at `/settings/business/setup`, separate from account setup. |

Nothing in the approved ADRs is overridden. New decisions get ADR-0028+ (§5).

## 2. Policy-neutral vs policy-dependent work
- **Policy-neutral (built now).** Data structures, DB invariants, the posting engine, numbering, periods, reports over posted entries, the import pipeline, permissions and UI.
  - Tests use **explicitly configured synthetic test policies**. They are fixtures, not approvals.
- **Policy-dependent (gated).**
  - posting templates whose debit/credit roles depend on the legal form (C-1) or on the owner-expense policy (C-3);
  - tax accounts (C-4);
  - WIP (C-2);
  - provisioning a real CoA (C-1 + CA);
  - activating opening balances for the real organization (C-6).
- **Gate mechanism.** Each gated capability has a `PolicySetting` key with no default value. The service refuses with `POLICY_NOT_CONFIGURED`, and the UI does not render the entry point until the key is set by an authorised user with step-up and an audit record.

## 3. Milestones
Status: ⏳ not started · 🔨 in progress · ✅ done · 🛑 gated.

### M1 — Baseline review and accounting decision gate ✅ (this document + decision gate)
- **Acceptance:** plan, decision matrix and Gujarati questions committed; no code depends on an unanswered decision.

### M2 — Configurable business setup ⏳
- **Scope.** Organization profile:
  - legal name, trade name, address, contact, registration numbers (PAN, GSTIN, CIN/LLPIN as data);
  - logo (exists);
  - base currency INR (fixed), timezone Asia/Kolkata (exists).
- **Settings.** Legal structure (value chosen by the org; **no default**); FY start month (proposal April, confirmed by the user).
- **GST registration status.** Choices: *not configured* / none / regular / composition. GST is never enabled automatically.
- **Owners/partners/directors register.** Party role and profit share %. Shares must total 100% for a partnership or LLP; the check is mechanism only.
- **Effective-dated policy registry** (Zod), with a hard-lock after the first posting (`trg_policy_lock` exists in doc 05, implemented here).
- **Wizard.** Six plain-language steps: business, legal form, owners, financial year, GST, review. Simple and Advanced mode share the same services.
- **Depends on:** M1.
- **Acceptance:** wizard completes for each of the 4 legal forms on a test org; locked policies refuse change (DB + service); every change is audited.
- **Tests:** unit (policy registry validation, share-total rule); integration (lock trigger, audit, RLS); E2E (wizard en/gu, mobile).

### M3 — Chart of accounts ⏳ (mechanism) / 🛑 G1 (real templates)
- **Scope.**
  - `account` table: code, name, nameGu, class (ASSET/LIABILITY/EQUITY/INCOME/EXPENSE), group key, parent, description, status, `isSystem`, `bookId`;
  - `account_group` (the 18 groups of the brief), with "not every account is mandatory" via `optional` flags in templates;
  - `account_role_map`;
  - templates per legal form as versioned code data, `status: DRAFT_PENDING_CA` until reviewed.
- **Protection.** System accounts can't be deleted or have their class changed. After posting, no delete and no class or book change (DB trigger).
- **Gate.** Provisioning the real org needs C-1 + CA review (G1). A test org can be provisioned with any template.
- **Depends on:** M2.
- **Acceptance:** snapshot test per legal form; provisioning creates zero journal entries; protection enforced in the DB.
- **Tests:** unit (class rules, template integrity: every posting role maps to exactly one account); integration (triggers, RLS); E2E (CoA screen).

### M4 — Financial years and periods ⏳
- **Scope.**
  - `fiscal_year`, `accounting_period` (monthly), with status OPEN / LOCKED;
  - lock and reopen need permission + step-up + reason + audit;
  - FY close is a placeholder state only. The closing entries depend on the legal form (G1) → deferred.
- **Depends on:** M2 (FY start month).
- **Acceptance:** periods generated for any FY start month; posting into a locked period is rejected by the DB; reopen is audited.
- **Tests:** unit (FY/period date maths in Asia/Kolkata, leap years); integration (lock trigger, concurrency).

### M5 — Central journal and posting engine ⏳
- **Scope.**
  - `book` (BUSINESS / OWNER_PERSONAL), `journal_entry`, `journal_line` (NUMERIC(18,2)), with dimensions site/party/costHead/owner where the schema has them;
  - entry fields: intent, `affectsPnL`, `sourceType`/`sourceId`, `idempotencyKey`, `reversalOf`, `templateVersion`, `postedBy`, approval metadata, attachments via `Attachment.ownerType`.
- **DB safeguards** (doc 05 list): 1–4, 8, 9, 10 + tenant composite FKs + `unique(organization_id, idempotency_key)` + `unique(source_type, source_id) WHERE status = POSTED`.
- **Engine.** `postVoucher()` is the only writer (the app role gets INSERT on ledger tables only through SECURITY DEFINER functions, or only from the ledger module: decided in ADR-0028). `reverseEntry()`.
- **Depends on:** M3, M4.
- **Acceptance:** doc 13 Phase 1 AC3 + AC5; scenarios F, G, I, J, K.
- **Tests:** integration (balanced/unbalanced, ≥2 lines, both-side, atomicity, concurrency, idempotency, immutability, reversal, cross-tenant, cross-book, P&L guard); reconciliation invariant script `npm run verify:ledger`.

### M6 — Voucher management ⏳
- **Scope.**
  - `voucher` document: types RECEIPT / PAYMENT / JOURNAL / CONTRA / OPENING / REVERSAL; lifecycle DRAFT → PENDING_APPROVAL → APPROVED → POSTED → REVERSED, with CANCELLED for unposted vouchers;
  - `number_sequence` per (org, voucher type, FY), gap-free, allocated at posting inside the posting transaction (row lock);
  - number format from a policy key (prefix per type), with a neutral default `RV/2026-27/0001` shown for confirmation.
- **Forms.** Simple forms "પૈસા આવ્યા / પૈસા આપ્યા / રોકડ ↔ બેંક" and Advanced journal lines. Same service.
- **Gate.** Owner-capital and owner-paid intents depend on C-1/C-3 (G1/G3). The generic receipt/payment/contra/journal with explicit accounts is neutral.
- **Depends on:** M5.
- **Acceptance:** AC4 (gap-free under parallel load); draft edits never touch the ledger; posted voucher is read-only.
- **Tests:** integration (numbering concurrency, lifecycle transitions, authz matrix); E2E (create → post → view journal, Gujarati).

### M7 — Cash and bank management ⏳
- **Scope.**
  - cash accounts and bank accounts (`bank_account` details: bank, masked account number, IFSC) as ledger accounts in the cash/bank groups;
  - receipts, payments and transfers through M6;
  - cash book / bank book with running balance **derived from posted lines** (no stored balance).
- **Depends on:** M6.
- **Acceptance:** scenarios B, C; transfer never touches P&L (`trg_pnl_guard`); book continuity (closing = next opening).
- **Tests:** integration (continuity, reconciliation); E2E.

### M8 — Opening balances and migration foundation ⏳ / 🛑 G6 (real activation)
- **Scope.**
  - `import_batch` / `import_row` staging: upload (existing encrypted files), column mapping, validation, duplicate detection (hash of normalized row + batch fingerprint), preview, dry run, error report (CSV), approval, idempotent commit, reconciliation summary;
  - templates: CSV/XLSX for opening balances, parties, sites, historical transactions (ExcelJS, already planned);
  - opening-balance commit posts **one** OPENING voucher per book per cutover date; a second opening for the same book/date is rejected.
- **Gate.** No strategy (A/B/C) is chosen in code. The real org's activation needs C-6 answers + inspection of the actual source data (G6). No real data in dev or CI.
- **Depends on:** M6, M7.
- **Acceptance:** AC6; scenario L; re-running the same file creates nothing new.
- **Tests:** unit (parsers, validators); integration (dry run = no writes, idempotent commit, reconciliation).

### M9 — Foundational financial reports ⏳
- **Reports.** Chart of accounts, general ledger, account ledger, journal register, voucher register, cash book, bank book, trial balance, opening-balance verification, period status.
- **Rules.** All money figures come from the metric registry `src/modules/reports/metrics` over posted lines, with a mandatory book filter. Filters: dates, FY, account, voucher type, status, site. Export: CSV + XLSX.
- **Depends on:** M5–M8.
- **Acceptance:** TB balances; report totals equal ledger sums (invariant test); personal-book lines never appear.
- **Tests:** unit (metric functions); integration (reconciliation); E2E (TB, ledger).

### M10 — Permissions and security review ⏳
- **New permissions:** `business.setup`, `accounting.policy.manage`, `coa.read/manage`, `voucher.create/approve/post/reverse`, `cashbank.manage`, `period.lock/reopen`, `opening.manage`, `import.run/approve`, `reports.finance.read`, `book.personal.own`.
- **Role mapping.** Step-up for: policy change, reverse, period lock/reopen, opening commit, import approve.
- **Rule.** Personal books are readable only by their owner (RLS on `app.user_id` → owner link).
- **Acceptance:** authz matrix covers every new action; IDOR tests with foreign ids.

### M11 — UI/UX and localization review ⏳
- Simple-mode labels as in the brief. The vocabulary scan extended to the new screens. 360 px first, light and dark, empty and loading states, en/gu parity.

### M12 — Automated testing and CI verification ⏳
- All Phase 0 tests still pass. Acceptance scenarios A–L as integration tests; A, D and E run only under a synthetic test policy fixture. CI green on the PR.

### M13 — Documentation and completion report ⏳
- Update doc 05 (as built), doc 08 (if anything was clarified), the permission matrix, test report, migration doc, ADRs, `docs/PHASE-1-COMPLETION-REPORT.md`. Stop for review; Phase 2 is not started.

## 4. Order of work
M1 → M2 → M4 → M3 (mechanism) → M5 → M6 → M7 → M9 → M8 → M10–M13.
Gated items are skipped and listed as 🛑 in the completion report until the owner and CA answer.

## 5. ADRs planned
- 0028 — Ledger write path: only the ledger module; DB guards; idempotency.
- 0029 — Voucher document lifecycle separate from journal entries.
- 0030 — Gap-free voucher numbering at posting time.
- 0031 — Policy gates: no default for legal or tax facts.
- 0032 — Import staging pipeline.

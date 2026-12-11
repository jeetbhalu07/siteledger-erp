# Session Handover

Update this at the end of every session. Newest entry on top.

---

## 2026-12-11 — Session 14: PR #9 merged; Package 5 — offline entry and synchronization

**Merge record (PR #9)**
- Two pre-merge review fixes after the first approval (`8e4156a`, `f352287`) changed the head, so fresh approval was requested and given for `f352287`. Final checks: head `f352287`, CLEAN, 6/6 checks green (PR run 48756412352, push run 48756399894), clean tree.
- Merged with a merge commit **`80ed1fd`**; branch `phase-2/rojmel-day-close-cash` kept. Post-merge `main` CI [run 48760080168](https://github.com/jeetbhalu07/siteledger-erp/actions/runs/48760080168) **success** (verify, secrets-scan, images incl. Trivy and smoke). Package 5 started only after that.

**Done (branch `phase-2/offline-entry-sync`, from `80ed1fd`)**
- Threat model written first: **ADR-0041** (assets on the device, shared phones, stale permissions, duplicates, unknown outcomes, tampered client, service worker, eviction/quota, device loss; behaviour at sign-out, expiry, org switch, suspension). ADR-0035 implementation note.
- Migration `20261214120000_phase2_offline_sync` (hand-written; Prisma's diff wanted to drop `guard_tx` — not applied): `attachment.client_key` (+ unique per organization), `voucher.client_fingerprint`.
- Server: `src/modules/offline/{service,fingerprint}.ts` (drafts only via `createDraft`; owner check; advisory-locked submission id; replay returns the same draft; fingerprint conflict refused; closed month / no financial year refused; duplicate check; photos linked once), `src/features/offline/{actions,schemas}.ts` (`defineAction`, `voucher.create`, site check, rate limit), `/api/offline/sync` (same-origin, 401/403/409/422/429, `no-store`); `/api/files` accepts an upload id (repeat → same file; another person's id refused).
- Browser: `src/lib/offline` (types, IndexedDB/memory store, queue, sync engine with back-off, Web Locks, crash recovery, transport, snapshot); `public/sw.js` (cookie-less offline page + static files only; network-first navigations); web manifest; `OfflineProvider` (owner-scoped, sends at start/reconnect/visible/every 30 s/"Send now", screen-reader announcements); header status pill; guarded sign-out (send now / delete and sign out / cancel) in the user menu and setup page; quick entry saves on the phone when offline or when an online save gets no answer (same id, marked uncertain), keeps the unfinished form, local bill photos (same compression/orientation), "Fix" for refused items; `/entries/offline` list; public `/[locale]/offline` page (own device: waiting entries + form from saved choices).
- en/gu messages (`offline.*`, 2 errors, 1 file message); docs 05, 10, 11, phase-2-plan, PROGRESS (P2-M10 ticked).

**Tests** (one suite at a time; advisory lock kept)
- Unit 115 (+21 `phase2-offline.test.ts`: queue isolation, no credentials stored, editability, sign-out, sync engine — lost answer, repeated sync, crash mid-sync, expiry, refusal, duplicate review, photos first with reuse, back-off; fingerprint; snapshot; service-worker cache scope), integration 702 (+13 `phase2-offline-sync.test.ts`, +6 matrix rows), E2E 45 (+6 `phase2e-offline.spec.ts`, Chrome offline emulation): **862 in total**; the matrix makes 495 permission checks.
- CI found a real defect (first PR runs): the offline provider's context value changed right after loading, and React then dropped the server HTML of streamed parts still hydrating and rendered them again, leaving a hidden late copy of the content (strict-mode duplicates in existing specs). Fixed at the source: the context value is constant per owner and components subscribe to changes (`useSyncExternalStore`). The existing assertions that caught it are unchanged.
- E2E fixes during development (no assertion weakened): the lost-answer journey now holds the network down until it has checked the waiting state (the app had correctly resent on its own); the spec reuses one signed-in session because sign-in is rate-limited per email (10 / 15 min — limit unchanged).
- Screenshots 48–55 in `docs/screenshots/phase-2/` (360 en/gu light/dark, 1280); older screenshots restored unchanged.

**Status**
- Browser emulation only: **not** real-device acceptance (PWA install, HTTPS, mobile networks need staging, C-7 deferred, ₹0). IndexedDB is not encrypted by the app (ADR-0041 residual risks). Background sync not used. N9/N10 unchanged and pending owner/CA; contractor organization financially inactive; all test data synthetic. Technical integration is not owner acceptance or CA approval.
- Outstanding: native Gujarati proofreading (incl. `offline.*`), manual accessibility review, human quick-entry timing, real-device offline test (C-7).

**Next steps**
1. Owner: review the Package 5 PR and approve its merge (not merged).
2. Package 6 / Phase 3 only after written authorization.

---

## 2026-12-11 — Session 13: PR #8 merged; Package 4 — Daily Rojmel, day-end cash counts, supervisor cash

**Merge record (PR #8)**
- Pre-merge confirmations on the approved head `6deeaa6`: (1) import provenance cannot be forged — an ordinary draft cannot gain an import batch by update, a non-opening entry with an approved batch is refused at insert, one entry per batch, approved only by the batch approver (integration test "import provenance cannot be forged"); (2) suspended organizations: the worker's `recurring_due` skips them, and "Make due drafts now" is refused because a suspended organization gets no request context (`UNAUTHENTICATED`) — now a permanent test in `tests/integration/session.test.ts`; (3) the edited unmerged migration gives the same schema and guards on a fresh database and on dev (`pg_dump -s` identical apart from pg-boss partitions and environment-owned items; dev checksum aligned; `prisma migrate status` up to date).
- Merged with a merge commit **`8152310`** on the owner's written approval; branch `phase-2/attachments-approvals` kept. Post-merge `main` CI [run 48737080533](https://github.com/jeetbhalu07/siteledger-erp/actions/runs/48737080533) **success** (verify, secrets-scan, images incl. Trivy and smoke).

**Done (branch `phase-2/rojmel-day-close-cash`, from `8152310`)**
- Migration `20261213120000_phase2_rojmel_day_close_cash_custody`: `account.custodian_membership_id` (+ CHECK, unique, trigger `account_custodian_guard`); `cash_day_close` (+ RLS, CHECKs, partial unique live count, trigger `cash_day_close_guard`, no delete); permissions `rojmel.read`, `cash.close`, `cash.close.review` for existing system roles.
- `src/modules/reports/metrics/rojmel.ts` (`cashPosition`, `rojmelDay`, `custodySummary`, `dayCloseHistory`); `src/modules/cash` (access rules, schemas, service: custody accounts, policy `cash.custody`, submit/review/reopen counts — nothing posts); `src/features/cash` (actions via `defineAction`, queries); voucher service refuses another holder's cash (`cash_custody_not_yours`), entry screens offer only usable accounts; quick entry accepts `from`/`to` for give/return cash; file purpose `cash-count-document`.
- Pages `/rojmel`, `/rojmel/closes`, `/rojmel/custody`; navigation "Daily Rojmel"; breadcrumbs; en/gu messages (no accounting vocabulary in simple screens).
- `reconciliationChecks` adds `rojmel_matches_books` and `cash_counts_never_post` (reports page).
- **Pre-merge review fix (2026-12-11, before merging PR #9):** the docs claimed `verify:ledger` ran the new invariants, but the script has its own SQL checks and did not; `cash_counts_never_post` also only looked for entries labelled as counts. Fixed: migration `20261213130000_phase2_cash_count_never_posts` (any `cash_day_close` write marks the transaction; entries, lines and vouchers cannot be inserted in it — N9 enforced by the database); `src/modules/ledger/invariants.ts` (shared by `verify:ledger` and an integration test) adds "transfers touch only cash and bank", "current counts state the ledger's cash exactly" and "N9 guard in place"; regression tests show both guards catch faults. Also hardened: `createDraft`/`updateDraft` now default to *not* all sites (previously all sites) when a caller omits it — no production caller did.
- **Second pre-merge review fix (2026-12-11):** the first guard used a transaction setting that the app role could reset, and blocked only entries written after a count. Migration `20261213140000_phase2_cash_count_guard_hardening` moves the marks into `guard_tx` (app role: no access; SECURITY DEFINER triggers) and adds the reverse-order guard `cash_day_close_no_posting`. Approve/record/reverse now re-check supervisor cash for the acting user (`assertCustodyForVoucher`). `verify:db` now covers the Package 3/4 tables' RLS (39 tables) and the N9 guards. Regression tests: both orders, app-role bypass attempts (setting reset, `guard_tx` writes, trigger disable, replication role), custody on approve/record/reverse, and a transfer reaching a spending account is caught by `verify:ledger`. Dev and fresh databases: same 17 migrations, identical schema apart from pg-boss partitions.
- ADR-0040 (new), ADR-0037 implementation note; docs 05, 08 §9 (reconciled to N9 record-only), 10, 11, 15 (#9 implemented, N9 note, new **N10** back-dated entries into a counted day — default allow and flag), phase-2-plan, PROGRESS.

**Tests** (one suite at a time; advisory lock kept)
- Unit 94 (+6), integration 683 (+20 Rojmel/cash service tests incl. 4 from the pre-merge review fixes, +30 matrix rows for 5 actions × 6 roles, +1 suspended-organization test), E2E 39 (+4 `phase2d-rojmel.spec.ts`): 816 in total; the matrix now makes 489 permission checks. Two existing assertions were extended (not weakened) for the two new reconciliation checks (exact key list; 6 checks shown as passed on the reports page).
- `verify:db`, `verify:ledger`, `audit:check` pass; full-history gitleaks: no leaks; files to be committed: no leaks. Screenshots 41–47 (360/768/1280 × en/gu × light/dark) in `docs/screenshots/phase-2/`; older screenshots restored unchanged.

**Status**
- N9 unresolved: differences are recorded and shown only — no shortage/excess, suspense, owner or wage entries, no balance adjustment. C-7 deferred (₹0, no deployment). Contractor organization still financially inactive; no supervisor cash accounts or counts exist for it. All amounts in tests and screenshots are synthetic. Technical integration is not owner acceptance or CA approval.
- Outstanding: native Gujarati proofreading (new strings too), manual accessibility review, human quick-entry timing, owner acceptance, CA review (N9, N10); C-7-dependent items; supervisor cash balance on the home screen (P2-M11).

**Next steps**
1. Owner: review the Package 4 PR and approve its merge (not merged).
2. Owner/CA when ready: N9 (what to do with a cash difference) and N10 (block or flag back-dated entries into a counted day).
3. Package 5 (offline drafts) only after written authorization.

---

## 2026-12-10 — Session 12: PR #7 merged (FU-1 resolved); Package 3 — entry documents, approval rules, recurring drafts

**Merge record**
- PR #7 (FU-1) verified (head `53c9eaa`, CLEAN, 6/6 checks green, 9 files) and merged with a merge commit **`3de03e5`** on the owner's written approval. Post-merge `main` CI [run 48591391837](https://github.com/jeetbhalu07/siteledger-erp/actions/runs/48591391837) **success**: unit 77, integration 570, E2E 30 (677), 0 expected failures; migrations; no leaks; audit OK. Branch kept.
- **FU-1 RESOLVED.** Regression tests and `scripts/recompute-party-name-keys.ts` (dry run by default) kept; `--apply` is not run on real business data without the owner's authorization. E2E dropdown and visible-field fixes kept.

**Done (branch `phase-2/attachments-approvals`, from `3de03e5`)**
- Migration `20261212120000_phase2_attachments_approvals_recurring`: `approval_rule`, `recurring_template`, `recurring_occurrence`; voucher `approved_fingerprint`, `recurring_template_id`; attachment `taken_at`; RLS; no-delete triggers; CHECKs incl. `voucher_approval_sod` (import batches exempt); triggers `voucher_approval_freeze`, `attachment_entry_guard`; `recurring_due()` for the worker; permissions `approval.rules.manage`, `recurring.manage`.
- P2-M6: `src/server/files/metadata.ts` (EXIF/GPS/XMP/IPTC removal for JPEG/PNG/WebP, orientation and capture time kept, malformed refused); purpose `entry-document`; `src/modules/attachments`; `DocumentPicker` (camera/file, client compression, progress, retry); quick entry photo-first; entry detail "Bills and receipts"; downloads audited and scoped to the entry.
- P2-M7: `src/modules/approvals` (rules, matching, fingerprint); voucher service: per-entry approval need, bill requirement, SoD, stale-approval refusal; `/approvals`, `/settings/approvals`; `src/modules/recurring` + worker job `recurring-drafts` (daily 05:15 IST) and `/entries/recurring` — drafts only.
- ADR-0039; docs 05, 10, 11, 12 (verification discipline), 15 (#12 note), PROGRESS, phase-2-plan D16–D20; CLAUDE.md fail-fast rule.
- **Pre-merge review (2026-12-11, before merging PR #8)** found and fixed, each with a regression test: (1) the DB self-approval exception was keyed only on `import_batch_id` — now opening balances only, plus trigger `voucher_import_provenance` (batch set only at creation from an APPROVED batch, never changed, one entry per batch, approved only by the batch approver); (2) no pixel-size limit — images over 12 000 px / 50 MP are refused (`files.tooManyPixels`); (3) JPEG segments after the first scan and data after the end marker were not cleaned — the whole file is now walked; (4) PNG/WebP used a drop-list — now an allow-list of image chunks; (5) suspended organizations still got recurring drafts — `recurring_due` now skips them. Also tested: a recurring draft in a locked month cannot be recorded. Not CA approval of historical balances.
- Fixed while testing: the shared `PNG_1PX` test fixture was a malformed PNG (IDAT length overran) — replaced by a valid one, with a regression test that the broken one is refused; the picker dropped the file extension of unchanged photos; E2E TOTP memory was single-entry on disk, so a second spec could replay the same user's code within one 30 s step — now per user (waits for the next step).

**Tests** (run one after another; advisory lock kept)
- Unit 88 (+11), integration 632 (+20 service tests, +42 matrix rows for 7 actions × 6 roles), E2E 35 (+5 `phase2c-documents-approvals.spec.ts`). `verify:db`, `verify:ledger`, `audit:check` pass. Screenshots 30–40 in `docs/screenshots/phase-2/`; older screenshots restored unchanged.

**Status**
- Contractor organization still financially inactive; G1, G3, G4, G6, N9 unchanged. No approval rules or recurring templates exist for it. Synthetic rules/amounts are test data only; technical approval is not owner acceptance or CA approval.
- Outstanding: native Gujarati proofreading (new strings too), manual accessibility review, human quick-entry timing, owner acceptance, CA review; C-7-dependent items.

**Next steps**
1. Owner: review the Package 3 PR and approve its merge (not merged).
2. Owner decisions when ready: approval rules (amounts, categories, sites, bill requirement) and recurring templates.
3. Package 4 (Rojmel day view/close, supervisor cash) only after written authorization.

---

## 2026-12-10 — Session 11b: FU-1 fixed (separate PR)

**Done**
- `partyNameKey` keeps Gujarati vowel signs (matras), so names differing only by matras no longer trigger the duplicate-party warning. Spacing, case, punctuation and "Shree/M/s" prefixes are still ignored.
- `scripts/recompute-party-name-keys.ts` (`npm run db:party-keys`, dry run by default, `--apply` writes) recomputes stored keys. It is idempotent and touches only `party.name_key`. Dev has 0 parties, so there was nothing to apply.
- Tests: the former `it.fails` is a normal unit test; 2 integration tests (duplicate rule with Gujarati names; recompute updates only stale keys and a second run finds none).
- Branch `phase-2/fu-1-party-name-key`, cut from `phase-2/categories-budgets-entry` (PR #6). Its PR shows PR #6's commits until #6 is merged.

**Merge record**
- PR #6 (Package 2) merged with a merge commit **`792506a`** after the owner's written approval. Pre-merge: head `9a8f357`, CLEAN, CI runs 48517143384 (push) and 48517148473 (pull request) green (secrets-scan, verify, images). Branch kept. Post-merge `main` CI [run 48526387099](https://github.com/jeetbhalu07/siteledger-erp/actions/runs/48526387099) on `792506a`: **success** (secrets-scan; verify: unit 76 + 1 expected failure (FU-1 marker, not yet fixed on main), integration 568, E2E 30, `verify:db`, `verify:ledger`, audit; images: build, Trivy ×3, smoke).
- PR #7 CI on `8abd22a`: push [run 48528749018](https://github.com/jeetbhalu07/siteledger-erp/actions/runs/48528749018) and pull request [run 48528757288](https://github.com/jeetbhalu07/siteledger-erp/actions/runs/48528757288) **success** (secrets-scan, verify, images). Tests: unit 77, integration 570, E2E 30 = 677 passing, 0 expected failures. CLEAN against `main`.
- This branch was then brought up to date with `main` by a merge commit (no force-push); its diff against `main` is the FU-1 change only.

**Next steps**
1. Owner: review and approve the FU-1 PR #7 (not merged). After deployment of real data, run `npm run db:party-keys -- --apply` once (only if parties exist).

---

## 2026-12-10 — Session 11: PR #5 merged; C-7 deferred; PR 2 categories, budgets and quick entry v2

**Done**
- PR #5 (Phase 2 PR 1, parties and sites) verified (head `1c6f838`, CLEAN, 6/6 green, gitleaks clean, contractor org 0 entries / not activated) and merged with a merge commit **`e0f3109`** on the owner's written authorization. `main` CI [run 48504379606](https://github.com/jeetbhalu07/siteledger-erp/actions/runs/48504379606) green. Branch kept.
- **C-7 DEFERRED BY OWNER**: ₹0 hosting, no deployment authorized; recorded in PROGRESS, doc 15, phase-2-plan §3, staging-proposal (with a read-only VPS resource-audit checklist — not run, no server contacted).
- PR 2 on `phase-2/categories-budgets-entry` (P2-M4, P2-M5):
  - migration `20261211120000_phase2_categories_budgets` (cost_head, entry_category, site_budget_revision, site_budget_line; voucher quick fields; triggers; CHECKs; grants);
  - `src/modules/categories`, `src/modules/budgets`, `src/modules/reports/metrics/sites.ts`; actions/queries in `src/features/{categories,budgets}`, `src/features/accounting/quick.ts` + `saveQuickEntryAction`;
  - pages `/settings/categories`, `/sites/[id]/budget`, `/entries/quick`; "+" quick actions open quick entry;
  - permissions `category.manage/approve`, `budget.read/manage/approve`; supervisors `voucher.read/create`;
  - policy `budget.warningThresholds` (OWNER_DECISION, not set);
  - ADR-0034 implementation notes, ADR-0038 (budgets); plan §9 D8–D15; docs 05, 10, 11.
- Fixed while testing: `categoryNameKey` dropped Gujarati vowel signs (now kept); a supervisor concurrency race on the same client key (key locked before the duplicate check); budget version labels.
- Tests: unit 77 (76 passing + 1 expected failure `it.fails` tracking FU-1; +16), integration 568 (+19 suite, +78 matrix rows), E2E 30 (+5 `phase2b-quick-budget.spec.ts`), all run one after another (advisory-lock safeguard). Quick-entry machine time 176 ms at 360 px (`docs/screenshots/phase-2/quick-entry-machine-timing.json`) — **not** the human 10–15 s target.

**Status**
- Real contractor organization still financially inactive; G1, G3, G4, G6 and N9 unchanged. Synthetic orgs only for posting tests.
- **Tracked follow-up FU-1 (open):** `partyNameKey` (PR 1) also drops Gujarati vowel signs, so duplicate-party warnings can be over-broad (non-unique index; no data loss). Fix = keep combining marks + recompute `party.name_key`. Recorded in PROGRESS "Tracked follow-ups"; regression test `it.fails` in `tests/unit/phase2-categories.test.ts`.
- Test-database safeguard added: integration and E2E suites hold an advisory lock on `siteledger_test`; a concurrent suite or reset is refused (CLAUDE.md, docs/12). Added after an integration run reset the database under a running E2E run (that E2E run was discarded and rerun alone).
- Outstanding: native Gujarati proofread, manual accessibility review, human quick-entry timing, owner acceptance, CA review; all C-7-dependent items.

**Next steps**
1. Owner: review PR 2 and approve its merge (not merged).
2. FU-1: fix the Gujarati party-name key (small PR, with key recompute).
3. PR 3: attachments for entries (compression, EXIF strip) and approvals/recurring drafts (P2-M6, P2-M7).

---

## 2026-12-10 — Session 10: Phase 2 started — PR 1 parties and sites

**Done**
- The owner authorized Phase 2 in writing (master development authorization). PR #4 (plan, docs only) was verified (5 docs files, CLEAN, 6/6 green, head `04dbd0e`) and merged with a merge commit **`eff23ad`**. `main` CI [run 48493404243](https://github.com/jeetbhalu07/siteledger-erp/actions/runs/48493404243) green (secrets-scan, verify, images).
- P2-M1: ADRs 0033–0037 accepted; `docs/staging-proposal.md` (C-7 proposal only — nothing provisioned or bought); doc 05 and doc 11 reconciled; plan §9 lists discrepancies D1–D7.
- P2-M2 parties and P2-M3 sites on branch `phase-2/parties-sites`:
  - migration `20261210120000_phase2_parties_sites` (party; site extended; site_milestone, site_progress, site_change_order, site_status_change; RLS; guard triggers; CHECKs; permissions for existing roles);
  - permissions `site.read/create/manage/progress`, `party.read/manage`;
  - services `src/modules/parties`, `src/modules/sites`; actions/queries in `src/features/{parties,sites}`;
  - pages `/parties`, `/parties/new`, `/parties/[id]`, `/sites`, `/sites/new`, `/sites/[id]`, `/sites/[id]/edit`; menu items Sites and Parties;
  - site files reuse the encrypted upload route (purposes `site-photo`, `site-document`, site-scoped reads).
- Tests: unit 61 (+10), integration 471 (+19 phase-2 suite, +72 matrix rows), E2E 25 (+5 `phase2-sites.spec.ts`). Screenshots `docs/screenshots/phase-2/`. Dev DB migrated; `verify:db` passes (12/12 migrations, RLS 31 tables).

**Status**
- No financial behaviour changed: parties and sites create no ledger entries; contract amounts are records.
- Real contractor organization still inactive (gates G1–G6 closed). N9 open.

**Next steps**
1. Owner: review PR 1 (parties and sites) and approve its merge (not merged).
2. Continue PR 2 (cost heads, categories, budgets, quick entry v2) on a branch based on `phase-2/parties-sites` (documented dependent branch).

---

## 2026-12-10 — Session 9: Phase 1 merged into `main`; Phase 2 plan (not started)

**Done**
- The owner approved merging PR #3 in writing. After pre-merge checks (open, CLEAN, 6/6 checks green, head `dc27ef6` = reviewed, gitleaks clean, contractor organization inactive with 0 entries), PR #3 was merged with a merge commit: **`b84d493`**. The branch `phase-1/accounting-engine` is kept.
- `main` CI on `b84d493`: [run 48488661080](https://github.com/jeetbhalu07/siteledger-erp/actions/runs/48488661080) green (secrets-scan; verify: lint, shellcheck, typecheck, unit, integration, `verify:db`, `verify:ledger`, build, E2E, dependency audit; images: BuildKit build, Trivy HIGH/CRITICAL ×3, full-stack smoke).
- `docs/phase-2-plan.md`:
  - scope reconciled with the roadmap;
  - ADRs 0033–0037 proposed;
  - milestones P2-M1…M16;
  - the C-7-dependent tasks listed explicitly;
  - decisions, security and acceptance tests.
- New question N9 in doc 15: how to treat day-close cash differences (CA).

**Status (unchanged by the merge)**
- Phase 1: technically complete and verified.
- Not recorded: owner acceptance of Phase 0 and Phase 1; CA review of the chart templates.
- Gates G1–G6 are closed, and the contractor's organization is inactive.
- Still to do: the human quick-entry timing, the Gujarati proofread and the manual accessibility review.

**Next steps**
1. Owner: review `docs/phase-2-plan.md` and approve the start of Phase 2 (or adjust its scope). Decide C-7 for staging.
2. On approval: P2-M1 (ADRs 0033–0037, doc reconciliation) on branch `phase-2/<topic>`.

---

## 2026-12-09 — Session 8: Phase 1 accounting screens (independent Phase 1 work complete)

**Done** (branch `phase-1/accounting-engine`, depends on PR #2 `phase-0/signoff-docs`)
- Screens, all reading figures from the metric registry and writing through `src/features/accounting/actions.ts` (`defineAction`):
  - `/entries`: list, quick entry, detail, edit, approval, record, send back, cancel, undo with step-up;
  - `/accounts`: tree, add/change, on/off, history;
  - `/money`: ledger-derived balances, add account, statements;
  - `/reports`: cash book, bank book, entry register, month status; advanced: trial balance, general ledger, journal register, opening check, reconciliation checks;
  - `/periods`: lock, reopen with reason + step-up, history;
  - `/imports` (advanced): sources, upload, typed rows, batch review, mapping, approve, archive.
- Duplicate submits: `voucher.client_key` + unique index (migration `20261210090000_voucher_client_key`).
- Routes:
  - `/api/export/[report]` (CSV: permission, rate limit, audit, formula guard, BOM);
  - `/api/imports/upload` (same-origin, limits, content sniffing).
- Message namespaces `acct.*` and `imports.*` hold accounting terms and are advanced-only; the vocabulary test exempts them.
- `npm run verify:ledger` (8 read-only invariants), also run in CI after the integration tests.
- Tests:
  - unit 49;
  - integration 380 (new `phase1-accounting.test.ts`, +120 matrix rows);
  - E2E: new `phase1-accounting.spec.ts` (5 journeys) on a synthetic "Demo Builders (test)" org seeded in `seed-e2e.ts`, which is activated with fixture policies only.
- Docs: ADR-0032; doc 05/10/11; migration-foundation; test report; PROGRESS; `docs/PHASE-1-COMPLETION-REPORT.md` (includes the read-only storage audit).

**Final verification (same session)**
- CI run 48343274483 on `17a17b5`: secrets-scan, verify and images all green.
- Integrity review: the table in the completion report §6. `verify:ledger` is read-only (`BEGIN READ ONLY`) and runs in CI.
- Fixed:
  - 768 px overflow on Phase 1 pages (`grid-cols-1` on page grids);
  - breadcrumb "User details" on Phase 1 pages (`src/config/breadcrumbs.ts` + unit test).
- Added:
  - E2E tablet check (6 screens × gu-dark/en-light);
  - quick-entry system timing (0.66–0.84 s; human time not measured, so the target is not claimed).
- Demo for manual review: `npm run demo:seed` → `DEMO – Sample Builders (synthetic)` in the dev DB, with simulated values clearly labelled. Credentials are in `.secrets/demo.json` (one-time passwords, forced change + 2FA). Runbook: `docs/runbooks/demo-review.md`.

**Not done / gated (unchanged)**
- Gates G1/G2/G3/G4/G6 are closed. The contractor's organization stays undecided and must not be activated.
- Templates are not CA-reviewed.
- Not done: a manual accessibility pass, and an owner usability check of the quick-entry time.
- Integration (2026-12-09, owner's written approval for PR #2 only):
  - PR #2 was merged into `main` with a merge commit, `0239a1b`; `main` CI run 48351941218 is green.
  - The Phase 1 PR is open: https://github.com/jeetbhalu07/siteledger-erp/pull/3, CI green (run 48354276287 on `667a7d9`).
  - The owner has **not yet** approved merging PR #3 ("Not yet", 2026-12-10).
- Phase 0 and Phase 1 owner acceptance are not recorded.

**Next steps**
1. Owner: review the screens on the demo (<http://localhost:3000>, `docs/runbooks/demo-review.md`) and the screenshots; time a few quick entries; proofread Gujarati; answer Q1–Q10 (`docs/phase-1-questionnaire-gu.md`).
2. PR #3 (Phase 1 → `main`): keep CI green. Merge only after the owner's written approval.
3. Phase 2 (sites, quick entry, Rojmel) only after Phase 1 approval.

---

## 2026-12-09 — Session 7: Business requirements update (undecided structure/GST, multiple owners, mixed sources)

**Input** (owner, 2026-12-09):
- legal structure unknown; multiple owners (count not confirmed); GST unknown; historical records from mixed sources;
- earlier requirements unchanged.
- Recorded in `docs/phase-1-decision-gate.md` §1a: Q2 and Q7 partially resolved, everything else unresolved. **No gate changed.**

**Done** (branch `phase-1/accounting-engine`)
- Migration `20261209160000_stakeholders_sources_undecided`:
  - `UNDECIDED` business type; roles `TO_BE_CONFIRMED`/`OTHER`;
  - stakeholder fields: contact, dates, linked user with same-org FK, ownership %, agreed capital, profit share, loss share, authorities, DRAFT/CONFIRMED;
  - `import_source`; batch extraction method, review and archive state; row `source_ref` and warnings;
  - DB checks: ranges, confirmed role, review before approval; triggers: no stakeholder delete, archived batches frozen.
- Services:
  - GST `{status: UNDECIDED}`;
  - drafts before the structure is known, `confirmOwner`;
  - the chart refuses an undecided type or GST and creates per-person accounts only for confirmed people;
  - `OWNER_REIMBURSE` intent;
  - owner-wise ledger metrics (`metrics/owners.ts`);
  - import sources, `stageManual`, review / approve separation, cross-source duplicate warnings, archive, opening-vs-history overlap guard, strategy check.
- UI:
  - 9-step resumable wizard at `/settings/business` (Settings → Business setup, permission `business.setup`);
  - shows done / to do / not decided yet / waiting for owner / waiting for CA / needed before switching on;
  - en and gu, mobile and desktop, light and dark;
  - screenshots in `docs/screenshots/phase-1/`.
- Actions: `src/features/business/actions.ts` (13 actions via `defineAction`; CA approval and activation need step-up), plus matrix rows.
- Docs:
  - `docs/stakeholder-model.md`, `docs/migration-foundation.md`;
  - ADR-0029/0030/0031;
  - Phase 1 permission table in doc 11;
  - `docs/testing/phase-1-test-report.md`.

**Not done / gated**
- Pages still missing:
  - account list management;
  - cash/bank balances;
  - entries (money in/out/transfer forms, approvals);
  - reports and CSV export;
  - import upload/mapping/review;
  - month lock/reopen.
- Real values for Q1–Q10 are not set. The contractor's org must not be activated until Q1, Q2, Q3 and the CA approval exist.
- Phase 0 owner acceptance is still not recorded. PR #2 is still open, so the Phase 1 PR is not opened.

**Next steps**
1. Entries pages (simple money in/out/transfer, drafts, approval queue, undo), reusing `src/modules/vouchers`.
2. Account list and cash/bank pages; reports pages via the metric registry, plus CSV export.
3. Import pages (sources → upload → mapping → row review → approve), keeping post disabled until G6.
4. Month lock/reopen page; advanced-only message namespace for accounting terms.
5. Phase 1 completion report.

---

## 2026-12-09 — Session 6: Phase 1 started (policy-neutral ledger core)

**Done** (branch `phase-1/accounting-engine`, based on `phase-0/signoff-docs` / PR #2 so the docs don't conflict)
- M1: `docs/phase-1-plan.md` (M1–M13 reconciled with the roadmap and ADRs) and `docs/phase-1-decision-gate.md` (C-1…C-7 matrix, gates G1–G6, 10 questions in simple Gujarati).
- M4/M5:
  - ledger core: `book`, `account`, `fiscal_year`, `accounting_period`, `journal_entry`, `journal_line`, `number_sequence`, with RLS, composite tenant FKs and DB guards (ADR-0028);
  - engine `src/modules/ledger/service.ts`: `postEntry` (idempotent, gap-free numbering, locked-period check), `reverseEntry`, `createFiscalYear`, `setPeriodStatus` (audited);
  - FY maths for any start month (`fiscal.ts`); `moneyString()` in `src/lib/money.ts`;
  - `verify:db` checks the ledger tables and triggers;
  - 14 new en/gu error messages.
- Tests: unit 37 (+7), integration 129 (+21, scenarios A–K on synthetic test accounts). Lint + typecheck clean. E2E not re-run locally (no UI change); CI runs it.

- Backend for M2/M3/M6/M7/M8/M9 (commit `3993e80`):
  - migrations `20261209140000_business_setup_vouchers_imports` and `…140100_phase1_permissions` (14 new permissions; role grants);
  - `src/modules/setup` (policy registry classifies settings; activation requires all steps plus the recorded CA approval of the chart, then locks hard settings);
  - `src/modules/coa` (24 groups, draft templates per legal form marked DRAFT_PENDING_CA_REVIEW, provisioning creates no entries);
  - `src/modules/cashbank`, `src/modules/vouchers` (intents, lifecycle, self-approval blocked), `src/modules/reports/metrics/ledger.ts`, `src/modules/imports` (fflate for XLSX; exceljs rejected by `audit:check`, unzipper HIGH advisory).
  - Tests: unit 45, integration 151 (`tests/integration/phase1-setup.test.ts`, scenario L). verify:db 25 tables / 12 triggers.

**Not done / gated**
- No UI and no server actions for Phase 1 yet (M10/M11).
- No CoA templates provisioned (G1).
- Personal books blocked by a DB check until Phase 3.
- Owner intents gated (G1/G3); tax accounts (G4); real opening balances (G6).
- Phase 0 owner acceptance still pending (not recorded). PR #2 open, CI green.

**Next steps**
1. Server actions (`defineAction`, step-up for policy/activation/reverse/period/import approval) + authz matrix rows.
2. Setup wizard UI (9 steps, resumable), then accounts, cash & bank, entries, reports, import and periods pages; advanced-only message namespace for accounting terms.
3. E2E (en/gu, 360 px/desktop, light/dark) with screenshots; ADRs 0029–0032; completion report.

---

## 2026-12-09 — Session 5: Phase 0 merged; sign-off documentation; Phase 1 questionnaire

**Done**
- Owner approved the merge: PR [#1](https://github.com/jeetbhalu07/siteledger-erp/pull/1) was merged into `main` as merge commit `89e6dc87c05e1b7028ad7ab9376fef56749c6367`.
  - CI on `main` passed: [run 48250298924](https://github.com/jeetbhalu07/siteledger-erp/actions/runs/48250298924) (secrets-scan, verify, images).
  - `phase-0/foundation` is kept.
- Docs-only branch `phase-0/signoff-docs` → PR: records the technical completion in the completion report (§26), PROGRESS and this file.
- Phase 1 business questionnaire in simple Gujarati: `docs/phase-1-questionnaire-gu.md` (C-1…C-7 plus setup-wizard settings, with examples and suggested defaults).

**Current state**
- **Technical completion:** done. **Owner acceptance:** pending; record it only after the owner explicitly confirms the manual review.
- Local app: production build on http://localhost:3000 + worker, DB `siteledger`.
- No production deployment. Phase 1 not started. Furniture ERP untouched.

**Waiting on the owner**
1. Explicit confirmation of the manual review, which becomes Phase 0 acceptance (then tick the sign-off in PROGRESS).
2. Review and merge of the sign-off docs PR.
3. Answers to the questionnaire (C-1…C-7). **No financial or accounting functionality is built before them.**
4. Approval to start Phase 1.
5. Furniture ERP: decision on the read-only diagnostic plan (separate project).

**Next steps (only after approval)**
1. Enter the questionnaire answers into doc 15 and PROGRESS (decision register); turn accounting answers into ADR updates.
2. Phase 1 per doc 13 on a `phase-1/<topic>` branch from `main`. The ledger mechanism may be built before C-1/C-4, but no chart of accounts or tax seed before those answers and the CA review.

**Carried forward:** see completion report §14 (security limitations), §18 (deferred tasks) and §25 (C-1…C-7).

---

## 2026-12-09 — Session 4: Private GitHub repository and CI verification (complete, awaiting PR approval)

**Done**
- Pre-push review:
  - full-history gitleaks found no leaks;
  - the historical unmasked screenshots hold only throwaway E2E credentials, which are no longer valid (accounts gone; the test DB is recreated every run), so history was kept.
- Security work:
  - XSS E2E tests (`xss.spec.ts`, F-03);
  - CSP narrowed (`script-src-attr 'none'` …, ADR-0019 update);
  - `audit_verify` tenant scope (F-05, migration `20261209090000_audit_verify_scope`);
  - 403 for cross-site server actions (F-07);
  - `effect` override, so `npm audit` reports 0;
  - F-04 and F-06 deferred with reasons.
- Private repo https://github.com/jeetbhalu07/siteledger-erp (owner did the `gh auth refresh -s workflow` sign-in).
  - `main` and `phase-0/foundation` pushed.
  - Branch protection refused (paid feature), so a PR-only process applies (ADR-0027, CLAUDE.md).
- CI is green: secrets-scan (full history), verify (lint, typecheck, unit 30, integration 108, verify-db, build, E2E 10, audit), images (3 builds, Trivy 0/0/0, smoke 18/18).
  - Seven root-caused fixes on the way; see completion report §16.
  - Runtime images no longer contain npm/npx/corepack/yarn.
- Docs: completion report, test report, security audit, deployment runbook, ADR-0027, CLAUDE.md, PROGRESS.
- Pull request `phase-0/foundation` → `main` opened (merged in Session 5 after owner approval).

**Current state**
- The local app runs natively (production build on http://localhost:3000 + worker) against DB `siteledger`, now with migration 5/5.
- No production deployment. Phase 1 not started. Furniture ERP untouched.

**Waiting on the owner**
1. Review of the PR and the running app, then written approval to merge into `main`.
2. Approval to start Phase 1.
3. Answers to C-1…C-7 (C-1 and C-4 before any CoA/tax seed).
4. Furniture ERP: decision on the read-only diagnostic plan (separate project).

**Next steps (only after approval)**
1. Merge the PR (owner), then start `phase-1/<topic>` from `main`.
2. Phase 1 backlog from Phase 0: boundary lint plugin, `NumberSequence`, policy registry viewer.
3. Phase 8 security backlog: recovery-code HMAC (F-04) + key rotation (F-06), external pen test, real-certificate TLS scan.

---

## 2026-12-08 — Session 3: Phase 0 implementation (complete, awaiting sign-off)

**Done**
- All Phase 0 tasks on branch `phase-0/foundation` (see `docs/PHASE-0-COMPLETION-REPORT.md` for status per task, evidence and deviations).
- Tests: 30 unit, 107 integration (real Postgres), 7 E2E (incl. 100-screenshot UI matrix) — all pass.
- Security audit with evidence (`docs/security/phase-0-security-audit.md`); fixed a TOTP/recovery-code replay race (F-01).
- Production Docker stack built with BuildKit and smoke-tested at commit `9ea3fd1` (app 348 MB, worker 245 MB).
- Backup → destroy → restore drill passed; dev `backup:verify` passed.
- Infrastructure isolation guards after the Furniture ERP incident (`docs/incidents/2026-12-08-furniture-erp-docker-vm.md`).
- Docs: ADRs 0016–0026, runbooks (deployment, backup/restore, infrastructure isolation), UI review, test report, CLAUDE.md commands + isolation rules.

**Current state**
- App runs natively: `npm run start -- --port 3000` (production build) + `npm run worker`, against native PostgreSQL DB `siteledger`.
  The dev Super Admin ("Local Admin", org "Development Organization") has not signed in yet; first sign-in forces a password change + 2FA.
- Nothing pushed; no remote. `main` contains planning docs only.

**Waiting on the owner**
1. Manual review of the running app → Phase 0 sign-off → merge `phase-0/foundation` into `main`.
2. Approval to create a **private** GitHub repository and push, so CI (incl. image build, Trivy, smoke test) can run.
3. Furniture ERP (separate project): approval of the read-only diagnostic plan in the incident record. Do not touch it otherwise.
4. Answers to C-1…C-7 (C-1 and C-4 before Phase 1 seeds accounts).

**Next steps (only after approval)**
1. Push to a private remote, make CI green (rebuild images, run `scripts/smoke-stack.sh` in CI).
2. Phase 1 per doc 13: ledger mechanism, posting templates, metric registry, `verify:ledger` — no CoA/tax seed until C-1/C-4.
3. Phase 1 backlog from Phase 0: boundary lint plugin, `NumberSequence`, policy registry viewer, XSS payload E2E (F-03), recovery-code HMAC (F-04), `audit_verify` org check (F-05).

**Known issues** — see completion report §18 (CI not run; images not rebuilt since `9ea3fd1`; dev timestamps before UTC fix; 11 GB free disk).

---

## 2026-12-08 — Session 2: Planning v2 after owner review

**Done**
- The owner conditionally approved the architecture (ledger, site dimensions, owner ledger, inventory, immutable vouchers, PostgreSQL, modular monolith).
- All planning docs updated to v2 per the owner's 8-point review: configurable business setup (no hardcoded assumptions), UX-first Simple/Advanced modes with quick actions (10–15 s target), full owner money tracking with legal-structure-aware accounting and separate personal books, site 360, closure report with cash vs profit separation, the extended report dimensions, and development quality rules.
- The 23 open questions were classified (doc 15): 7 critical decisions C-1…C-7 remain.
- Added: `CLAUDE.md`, `docs/PROGRESS.md`, this file, ADRs 0001–0015, `docs/16-architecture-review.md`, `docs/runbooks/backup-restore.md`.
- Git initialised with `.gitignore`; initial commit on `main`.

**Current state**
- No application code yet; the repo contains docs only.
- Waiting on: (1) owner approval of the v2 plan to start Phase 0; (2) answers to C-1…C-7 (Phase 0 needs none of them).

**Next steps**
1. When the owner approves → create branch `phase-0/foundation` and run Phase 0 tasks 0.1–0.17 (doc 13 §4), ticking `PROGRESS.md`.
2. Record answers to critical decisions in `PROGRESS.md` and `15-open-questions.md`; turn C-2 into an ADR update (ADR-0014).
3. Before Phase 1: CA review of the CoA templates (C-1e).

**Known issues / notes**
- The claude-mem plugin is unavailable (its auth expired); continuity depends on these docs and git history.
- pnpm is not installed; use npm (or enable corepack).

---

## 2026-12-08 — Session 1: Initial planning
- Inspected the environment (empty directory; Node 22, Docker 29, PostgreSQL 16, git available).
- Wrote planning docs v1 (01–15).

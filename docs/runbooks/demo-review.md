# Runbook — synthetic demo organization for manual review (Phase 1)

Purpose: lets the owner try every Phase 1 screen on fictional data, without touching the contractor's organization.

## What it is
- `npm run demo:seed` (`scripts/seed-demo.ts`) creates **one** organization, `DEMO – Sample Builders (synthetic)` (slug `demo-review`, Gujarati name `ડેમો – નમૂના બિલ્ડર્સ (કાલ્પનિક)`), in the development database from `.env`.
- It only accepts databases named `siteledger` or `siteledger_<suffix>`, and refuses to run with `NODE_ENV=production`.
- It never changes another organization. If `demo-review` already exists, it does nothing. It never deletes or resets anything.
- **Everything is fictional and labelled.** Names end in "(synthetic)", and narrations start with `DEMO:`.
  - The business type (partnership of three demo partners with 40/35/25 profit shares), the GST status ("not registered") and the account-list approval are **simulated values**.
  - The approval is recorded as "SIMULATED – demo only, not a real CA approval".
  - None of these is a decision for any real business, and no CA has reviewed anything.
- The contractor's own organization stays "not decided yet" and is **not** activated.

## What it contains (as of the seed)

| Area | Demo content |
|---|---|
| Business setup | Profile, partnership, 3 confirmed demo partners (shares, agreed capital), plus 1 **draft** "possible fourth partner" (no accounts, no entries) |
| Chart of accounts | Partnership template, including per-partner capital and current accounts; simulated approval; accounting switched on |
| Cash & bank | Cash – office, Demo Bank (synthetic) |
| Entries | **Receipts**: 3 partner capital receipts and 1 client payment. **Contra**: bank → cash. **Payments**: cement, labour, site small items. **Journal**: one reclassification (advanced view). Also one payment that was undone, and one **draft** of ₹9,999.00 that must not appear in any balance or report |
| Expected balances (as on 09-12-2026) | Cash ₹16,149.50 · Bank ₹13,54,749.25 · Total ₹13,70,898.75. All four ledger checks pass; `verify:ledger` passes |
| Old records | Source "Demo old office sheet (synthetic)", plus one staged opening-balance CSV with 2 OK rows and 1 problem row. Recording is blocked: no approved migration plan (gate G6) |
| Months | FY 2026-27 with 12 open months. Try lock → reopen (a reason and step-up are needed for reopening) |

## Access (local only)
1. Run the app: `npm run build && npm run start -- --port 3000`, or use the "web-prod" launch configuration. Then open <http://localhost:3000>.
2. Sign-in details are in `.secrets/demo.json`. The file is git-ignored, has mode 600, and lives on this machine only. Open it yourself, for example with `cat .secrets/demo.json` in a terminal. Passwords are never printed by the script or committed.
3. Users. Each has a **one-time password**. The first sign-in makes you choose a new password, and the owner and accountant also set up two-step verification with an authenticator app. This is the normal login flow; there is no test-only bypass.
   - `demo.owner@example.test`: Owner + Super Admin, advanced view. Everything, including setup, approvals, months and old-record approval.
   - `demo.accountant@example.test`: Accountant, advanced view. Entries, accounts, cash & bank, reports, months, old records (no approving them).
   - `demo.clerk@example.test`: Data entry, simple view. Drafts only, with no reports and no accounting words.
4. Switch between English and Gujarati, and between light and dark, from the user menu. The simple/advanced view is a user preference.

## Removing it later
There is no automatic removal, because data is never deleted silently. To remove the demo, restore a development backup taken before the seed, or recreate the development database (`npm run setup:dev`, which needs typed confirmation). That is the owner's decision.

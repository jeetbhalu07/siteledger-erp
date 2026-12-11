# 10 — UI/UX Sitemap & Design System

Version 2 (2026-12-08). **UX is the highest priority.** Users may have no technical or accounting knowledge.

## 1. Two modes
| | Simple mode (default for Owner, Supervisor, Data Entry, Read-only) | Advanced mode (Accountant, Super Admin; Owner may switch) |
|-|-|-|
| Language | "Money in / Money out / To pay / To receive / Who paid / Spent on" | Adds Dr/Cr, ledger, voucher, journal, account codes |
| Navigation | Home, Add (+), Sites, Labour, Money, Reports | Adds Accounts (vouchers, ledgers, bank rec, GST/TDS, periods), Policies |
| Transaction detail | Plain sentence: "₹2,500 diesel for Site A, paid by Rameshbhai from pocket. Business now owes Rameshbhai ₹14,200." | Same, plus a collapsible "Accounting entry" panel showing the lines |
| Corrections | "Cancel / Correct" (creates a reversal behind the scenes) | Reverse voucher, journal adjustments |
Mode is a per-user preference; the permission `ui.advanced` decides whether the toggle appears. Server authorisation is identical in both modes — the mode changes presentation only.

**Vocabulary guard:** Simple-mode message keys live in `messages/{en,gu}/simple.json`. A CI test renders Simple-mode routes and fails on forbidden terms (debit, credit, journal, ledger, voucher, Dr, Cr, ઉધાર/જમા in the accounting sense, etc.).

## 2. Mobile-first quick actions (bottom sheet from the "+" button)
```
┌──────────────── + Add ────────────────┐
│  💸 Money out      💰 Money in         │
│  👷 Attendance     🧱 Material bought  │
│  🙋 I paid (owner) 🤝 Pay contractor   │
│  🏦 Client paid    🔁 Move money       │
│  📷 Snap a bill    ⭐ Repeat recent     │
└────────────────────────────────────────┘
```
### Quick "Money out" (10–15 s target)
1. Big amount field with numeric keypad, already focused. Indian grouping is applied while typing.
2. Category chips: the 8 most frequent for this user and site, then "More…" (searchable, gu/en).
3. Site: defaulted to the last site or the supervisor's own site. One tap to change.
4. Paid by: defaulted (supervisor → "My cash", owner → "Me", office → "Office cash"). Chips: My cash · Office cash · Bank · UPI · Owner ▸ · On credit.
5. **Save** (sticky bottom button). A toast offers "Add photo / note / party" and "Undo" for 10 s; undo cancels within the window.
- Optional fields are hidden under "More details" (date, party, description, bill no.).
- Duplicate guard and approval rule run on save. If the entry needs approval, the user sees "Sent to owner for approval".
- The draft is saved to IndexedDB on each keystroke, and submissions are queued when offline (with an idempotency key).

> **Phase 1 as built (2026-12-09, ADR-0032).** The "+" sheet offers Money in, Money out and Move money (for `voucher.create`); they open `/entries/new?intent=…`.
> - Required fields: amount (focused, numeric keypad), where the money went in or came out (defaults to the last cash/bank account used), and what it was for. The date defaults to today.
> - Optional fields: from/to whom, site, reference, note.
> - A plain-language sentence confirms the entry before saving ("₹1,200.50 paid from Cash – office for Site miscellaneous.").
> - "Record" follows the approval policy and becomes "Send for approval" when approval is on. Users who cannot record see only "Save draft", with the reason.
> - A per-form key prevents double submits. After saving, the form clears for the next entry and keeps the date and the money account.
> - Category chips, the site default, the offline queue, photo capture and the undo toast are Phase 2 (Rojmel/quick entry).
> - The 10–15 s target has **not** been measured with real users yet (see §6).
>
> **Phase 2 PR 2 as built (2026-12-10).** `/entries/quick?kind=OUT|IN|TRANSFER` (the "+" sheet opens it).
> - Required: amount (focused), category (large buttons, recently used first, 8 shown + "more"), payment mode chip (Cash/Bank/UPI/Cheque/Other) with the matching cash/bank account, and the site when the category needs one (pre-chosen when the user has one site).
> - Optional: party, note; the date defaults to today. No new required fields beyond doc 10's flow.
> - "Record"/"Send for approval"/"Save draft" follow permissions and the approval policy; unapproved categories save drafts only.
> - Same-day duplicates (amount, site, party, category) ask before saving. "My recent entries" offers Repeat, which opens a new draft dated today.
> - Not yet: offline queue (PR 5), photo capture (PR 3), undo toast. Machine time 0.18 s in E2E; the human target is unverified.
>
> **Phase 2 Package 5 as built (2026-12-11, ADR-0035, ADR-0041).** Offline quick entry.
> - No connection (or no answer from the office): the quick-entry form shows a banner and a single "Save on this phone" button; bill photos are compressed and kept on the phone. Nothing is recorded offline; every saved entry reaches the office as a **draft**. No new required fields.
> - The unfinished form is kept on the device and brought back after a reload or a closed browser ("Start fresh" clears it).
> - `/entries/offline` "Saved on this phone": needs attention (not accepted, with the office's reason; possible duplicate with links and "Save anyway"; sign in needed), waiting to send, sent (link to the draft; "Clear sent"); "Send now"; delete with confirmation (a stronger warning when the last try got no answer); "Fix" only after a definite refusal; "This is my own phone" switch with the shared-device warning.
> - Header pill: Offline / n waiting / n need attention (links to the list); screen-reader announcements for offline, back online, sent and attention.
> - `/[locale]/offline` (public, shown by the service worker without a connection): on a device marked as its owner's, their waiting entries and the entry form from saved choices; otherwise only "you are offline".
> - Sign-out with unsent entries asks: send now / delete n entries and sign out / cancel.

### One-click attendance
Site → date (today) → list of yesterday's workers, all pre-marked Present → tap a worker to cycle Present → Half → Absent; long-press for OT hours → **Save**. Running total of workers and today's labour cost shown. "Add worker" quick-register inline. Conflict badge if a worker is already marked at another site today.

### Quick owner entry ("I paid" / "I took" / "I put in")
Owner avatar (pre-selected for an owner user) → what happened (cards in plain words) → category / site or "Personal" → amount → Save. The result sentence shows the new "Business owes you" balance.

### Quick material purchase
Supplier (recent list) → material (recent for this site) → qty + rate *or* total → delivered to (site/store; "used right away" toggle) → paid now (mode) / later → 📷 bill → Save.

### Quick client payment / contractor payment
Party → amount → mode → auto-allocation preview ("Clears RA Bill 3 ₹1,20,000; ₹30,000 kept as advance") → Save.

### Camera bill upload
Native camera capture (`<input capture>`), client-side compression (WebP/JPEG ≤ 500 KB, max 2000 px), EXIF stripped except date, background upload with retry. It can be attached to an existing entry or start a new "Money out" with the photo first.

### Recent & favourites
Home shows "Recent (mine)" with ⭐ repeat; pinned categories; "Same as yesterday" for recurring site costs.

Package 4 (2026-12-11): `/rojmel` Daily Rojmel (date with previous/next/today, account and site filters; cash and bank cards with opening, received, paid, moved in/out between own accounts and expected closing; accounts with holder and count status; money in and out; moves between own accounts; spending by category; "not recorded yet" listed apart); "Count cash" dialog (expected cash, counted cash, difference warning, required explanation, notes, photos; states that nothing is adjusted); `/rojmel/closes` cash count history (filters, short/extra, changed-after-count, review, reopen with reason); `/rojmel/custody` supervisor cash (period, given/returned/paid/received, spending by site, last count, give cash / return cash into quick entry, add account, on/off). Navigation item "Daily Rojmel" (`rojmel.read`). The `rojmel /day/[date] /day-close` tree above is realised as query parameters on `/rojmel` plus `/rojmel/closes`.

Package 3 (2026-12-10): quick entry shows "Bill photo (optional)" first (Take photo / Choose file, preview, progress, retry); the optional photo adds no required field. When an approval rule needs a bill, the send button appears only after one is attached. New pages: `/approvals` (approvers), `/settings/approvals` (owner), `/entries/recurring` (owner, accountant); entry detail has "Bills and receipts".

## 3. Sitemap
```
/login  /setup (first-run wizard: company, legal structure, owners, GST/TDS, FY, cash/bank, users)
/[locale]/
├─ home                     Simple dashboard (role-aware) · Advanced dashboard tab
├─ add/*                    quick action screens (deep-linkable, PWA shortcuts)
├─ approvals
├─ sites  /new  /[id]/{overview, money, rojmel, workforce, materials, spending, budget, billing, machinery, documents, closure}
├─ rojmel /day/[date] /entries /recurring /day-close
├─ labour /workers[/id] /attendance /piece-work /wage-runs[/id] /advances /payments /contractors
├─ owners /[ownerId]/{summary, history, site-spending, personal-book, monthly}
├─ materials /items /stock /moves /transfers /valuation
├─ clients  /leads /quotations /contracts /invoices /receipts /follow-ups /[id]
├─ vendors  /suppliers /contractors /[id] /agreements /bills /payments
├─ machinery /equipment /allocations /costs
│  Phase 1 as built: /entries [/new /[id] /[id]/edit] · /money · /accounts [/[id]] · /reports [/cash-book /bank-book
│  /register /periods; advanced: /trial-balance /general-ledger /journal /opening] · /periods · /imports [/manual /[id]] (advanced)
├─ accounts (Advanced) /vouchers /cash-book /bank-book /ledger /trial-balance /receivables /payables
│                      /bank-reconciliation /gst /tds /wip-adjustments /statements/{income,balance-sheet,cash-flow} /periods
├─ reports  catalogue → builder (period × dimension × metrics) → view / print / PDF / Excel
└─ settings /company /policies (legal, tax, revenue, wage rules, approvals, overhead, budget alerts)
            /users /roles /site-access /categories /cost-heads /materials-units /numbering
            /audit-log /backups /opening-balances /data-import
```

## 4. Layout
- **Mobile (default design target, 360–430 px):** bottom nav (Home · Sites · **+** · Labour · More), sticky action buttons, 48 px touch targets, single-column forms, numeric keypad for amounts, swipe actions on lists.
- **Tablet:** two-pane list/detail; icon sidebar.
- **Desktop:** collapsible sidebar, ⌘K global search, keyboard-first Rojmel table entry (Enter → next field, Ctrl+Enter save & new), data tables with saved views.

## 5. Design system
- shadcn/ui + Tailwind v4 tokens (light/dark), Inter + Noto Sans Gujarati, tabular numerals for money.
- Semantic colours: money in (green), money out (neutral/red-ish), warning (amber ≥ budget warn %), danger (overrun/error). Never colour alone.
- Core components: `AmountPad`, `MoneyText`, `CategoryChips`, `PayerChips`, `SitePicker`, `PartyPicker` (recent + search + quick create), `CameraCapture`, `ResultSentence` (plain-language confirmation), `DataTable`, `KpiCard`, `BudgetBar`, `StatusBadge`, `ApprovalBar`, `ModeGate` (hides Advanced UI), `ConfirmDialog`.
- Accessibility: WCAG 2.2 AA, screen-reader labels in both languages, focus order, reduced motion.
- Formats: `₹12,34,567.89`, `08-12-2026`, FY `2026-27`, Q1–Q4 per Indian FY.
- Print/PDF: letterhead, Gujarati font embedded, A4 portrait/landscape.

## 6. UX measurement
- Client timer from opening a quick action to a successful save, logged anonymously (`ux_metric` table: action, ms, device class). The dashboard for admins shows the median and p90. Target: Money-out median ≤ 15 s.
- Moderated usability tests at the end of Phases 2, 4 and 6 with real supervisors and the owner, in Gujarati.

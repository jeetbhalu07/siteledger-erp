# 01 — Product Requirements Document

Version 2 (2026-12-08). This version applies the owner's architecture review and conditional approval.

## 1. Vision
The owner of a construction and site-contracting business can see, in real time, every rupee that came in, went out, is owed, or is owed to them. That covers each site, each owner, and the business as a whole. The numbers can be trusted because they come from a double-entry ledger, but **nobody using the app needs to know accounting**. People record what happened in plain words ("Paid ₹2,500 for diesel at Site A from my pocket"), and the system writes the correct ledger entries in the background.

## 2. Business configuration (provisional defaults — all configurable, none hardcoded)
| Setting | Provisional default | Configurable values | Where stored |
|--------|--------------------|---------------------|--------------|
| Business type | Construction & site contractor | — | Company profile |
| Legal structure | **Not assumed** (chosen in setup wizard) | Proprietorship · Partnership · LLP · Private Limited | `PolicySetting legal.structure` (effective-dated, locked after first posting in an FY) |
| Companies | Single company | multi-company ready (`companyId` on all tables) | `Company` |
| Owners | 1..n owners/partners/directors | per-owner profit share %, capital mode | `Owner` |
| GST | Optional | Not registered · Regular · Composition | `PolicySetting tax.gst.*` |
| TDS | Optional, off | on/off per section (194C, 194J…), thresholds | `TaxRate`, `PolicySetting tax.tds.*` |
| Revenue recognition | RA bill / invoice-based | + optional period-end unbilled-revenue (WIP) accrual — see doc 08 §6 | `PolicySetting revenue.*` |
| Labour | Direct labour and labour contractors (thekedar) | per worker / contractor | `Worker`, `LabourContractorTerms` |
| Wage types | Daily · Hourly · Monthly · Piece-rate · Contract | per worker, effective-dated | `WageRate` |
| OT / half-day / holiday rules | rule sets, no fixed numbers in code | company → site → category → worker override | `WageRuleSet`, `WageRuleAssignment`, `Holiday` |
| Currency | INR | — | Company |
| Financial year | April–March | — | `FiscalYear` |
| Timezone | Asia/Kolkata | — | Company |
| Languages | Gujarati, English | per user | `User.locale` |

**Rule:** code never contains a business number (rate, %, limit, account code). The code holds *mechanisms* (posting templates, rule evaluators). The *values* live in configuration tables, which are seeded in a setup wizard and changed through Settings with an audit trail.

## 3. Users & interaction modes
| Role | Default mode | Primary needs |
|------|-------------|---------------|
| Super Admin | Advanced | Setup, users, policies, backups |
| Business Owner(s) | **Simple** (can switch) | Dashboard, approvals, own money, site profit, closure |
| Accountant | **Advanced** | Vouchers, ledgers, bank reconciliation, GST/TDS, period close |
| Site Supervisor | Simple | Attendance, site expenses, material, photos — assigned sites only |
| Data Entry Operator | Simple | Rojmel, bills, attendance entry |
| Read-only User | Simple | Permitted reports |

- **Simple mode:** plain-language actions ("Money in", "Money out", "Pay labour", "I paid from my pocket"). It never shows debit, credit, journal, ledger account or voucher type. Figures are shown as "Spent / Received / To pay / To receive".
- **Advanced mode:** everything in Simple mode, plus vouchers, account codes, Dr/Cr view of every transaction, journals, reconciliation, period locks and policy settings. Permission `ui.advanced` is required.

## 4. UX targets (highest priority)
| Target | Measure |
|-------|---------|
| Daily expense entry | **10–15 s** median, from tap on "+" to saved, on a mid-range Android phone (instrumented timer, verified in usability tests with real users) |
| Attendance for a 30-worker site | ≤ 30 s ("All present" one tap, then exceptions) |
| Zero accounting vocabulary in Simple mode | Copy review checklist + automated test scanning Simple-mode screens for forbidden terms (debit, credit, journal, ledger, voucher, Dr, Cr) in en and gu |
| First-day usability | A supervisor with no training can record an expense and attendance (moderated test, 5 users) |

Quick actions, each a single screen:
1. **Quick Rojmel entry** — amount (numeric keypad) → category chip (top 8 frequent for this user/site) → site (defaulted) → paid by (defaulted: own cash / owner / bank / UPI / credit) → Save. Note, party and photo are optional and can be added after saving.
2. **One-click attendance** — "Mark all present" plus tap exceptions (absent / half / OT hours); copies yesterday's roster.
3. **Quick owner expense** — "Who paid?" (owner avatar) → what for (category) → site or "personal" → amount.
4. **Quick material purchase** — supplier (recent) → material (recent) → qty × rate or total → to site / store → paid now or later → bill photo.
5. **Quick client payment received** — client/site → amount → mode → which bill (auto-suggest oldest due).
6. **Quick contractor / supplier payment** — party → amount → auto-allocate to oldest bills / or advance → mode.
7. **Camera bill upload** — capture on device, compress to under 500 KB, upload in the background, retry when offline.
8. **Recent transactions** — last 20 by me / for my site, with "repeat" and "edit draft".
9. **Frequent categories** — learned per user and site; can be pinned.
10. **Smart defaults** — today's date (IST), last site, the user's own cash account, the last party used for the chosen category.
11. **Duplicate guard** — warns when the same amount, site and category was entered within the last 10 minutes.

## 5. Modules (scope)

### 5.1 Executive dashboard
Simple mode: cash in hand and bank today; spent today, this week and this month; to receive; to pay; each owner's balance ("business owes you ₹X"); sites at risk (budget ≥ warning threshold); approvals waiting. Advanced mode adds: revenue, expenses and profit for the FY; monthly chart; site profitability comparison; GST and TDS dues; unreconciled bank items.

### 5.2 Site management — 360° view
Each site page shows the following tabs/cards. Every number comes from the shared metric registry (doc 08 §8), not from per-page code:
- **Info**: code, name, location, type, status, dates, supervisors, progress %, milestones, photos/documents.
- **Client**: client details, contract value, approved additional work (change orders), revised contract value.
- **Money summary**: received from client, outstanding from client, billed, unbilled work (estimate), spent (actual cost), budget, budget remaining, estimated cost at completion, current profit, projected final profit, cash surplus/deficit.
- **Daily Rojmel** for the site (date picker).
- **Workforce**: today's head-count, attendance grid per worker, per-person wages, total labour cost (direct + thekedar).
- **Materials**: purchases, received, consumed, in stock (qty & value), wastage.
- **Spending by who paid**: owner(s), supervisor imprest, office cash/bank, on credit.
- **Spending by head**: labour, material, contractor/sub-contract, machinery, transport, miscellaneous, overhead share.
- **Budget**: per cost head — budget, actual, remaining, % used, overrun flag.
- **Client billing**: RA bills, receipts, retention, TDS by client.
- **Closure** (when status = Completed).

### 5.3 Labour & workforce
Worker profiles (photo, phone, ID, skill, wage type & rate history, bank/UPI, contractor link). Wage types: **Daily, Hourly, Monthly, Piece-rate, Contract (lump-sum through work order)**. Configurable rule sets for half-day factor, standard hours, OT method (multiplier of hourly or fixed per hour), holidays (paid/unpaid, worked-holiday multiplier) and weekly off. Attendance by site per day; transfer between sites; piece-work measurement entries; advances and automatic recovery; wage runs; payments; payslips (gu/en). Thekedar modes: **labour supply** (attendance of their workers is tracked and accrued to the thekedar, with an optional commission) and **work contract** (measured-work bills). Reports: daily, weekly, monthly, worker-wise, contractor-wise.

### 5.4 Daily Rojmel
Quick entry (above), full register view per day with opening/closing balances for each cash account (office, each supervisor, each owner's "paid by owner" view) and bank/UPI. Approval workflow with rule-based limits. Recurring templates. Day close with physical cash count. Attachments.

### 5.5 Owner financial management
Track every rupee per owner:
- Capital contributions, withdrawals/drawings.
- Business expenses paid by the owner, split by type: purchases, labour payments, transport, miscellaneous, any category — each tagged to a site or to office.
- Owner personal expenses: (a) paid by the business on the owner's behalf → booked against that owner, never a business cost; (b) paid from the owner's own pocket → recorded in the owner's **personal book**, which is separate from the business books (optional per owner).
- Reimbursements from the company; loans to and from the owner; owner cash and bank transactions.
- **Outstanding payable to each owner** (or receivable from them).
- Owner transaction history, site-wise owner spending, and a monthly owner summary.

The accounting treatment is chosen automatically from the configured legal structure (doc 08 §3).

### 5.6 Material & inventory
Material master, purchases (stock, or direct-to-site consumption), site/store stock, issue/consumption (or computed from stock count), transfers, returns, wastage, weighted-average valuation. Purchase orders are deferred until after the MVP.

### 5.7 CRM & clients
Leads, follow-ups, quotations, contracts, payment milestones, invoices (RA/final, GST optional), advances, receipts, retention, outstanding balances and ageing, client statement.

### 5.8 Vendors & contractors
Supplier and contractor profiles, agreements and work orders, bills, advances, payments, TDS (optional), outstanding balances and ageing, statements.

### 5.9 Machinery & equipment
Owned and rented equipment, site allocation, rent, fuel, maintenance and repair, site-wise cost.

### 5.10 Accounting (Advanced mode)
Chart of accounts generated from the legal-structure template; vouchers; cash, bank and general ledgers; AR/AP; bank reconciliation; trial balance; income statement; balance sheet; cash-flow statement; optional GST/TDS; financial years and period locks; WIP/unbilled revenue adjustments (if enabled).

### 5.11 Profit & loss
Site-wise and business-wide P&L; estimated vs actual; direct vs indirect costs; labour and material analysis; owner-funded expense analysis; overhead allocation (reporting overlay); gross and net profit, margin %, budget variance; projected final profit.

### 5.12 Site closure
Reconciliation checklist → closure report answering the 16 owner questions (doc 08 §7) in four clearly separated blocks: **Accounting profit**, **Cash position**, **Still to receive**, **Still to pay**. Plus per-owner spending, budget overruns by head and leftover material. Lock and authorised reopen.

### 5.13 Reports
**Periods:** day, week (configurable start day), month, quarter (Indian FY quarters Q1 = Apr–Jun), FY, custom range.
**Dimensions:** site, owner, labour (worker), contractor, supplier, client, category, cost head, payment mode, user.
All reports can be printed and exported to PDF and Excel. They are built on one report engine that uses the metric registry — no report computes money on its own.

### 5.14 Roles, permissions, audit
Granular RBAC, site-level scope, approval rules, append-only hash-chained audit log, step-up re-authentication for sensitive actions.

## 6. Non-functional requirements
- **Correctness:** `NUMERIC` money; Decimal arithmetic only; every posting in a DB transaction; the DB enforces balanced, immutable entries.
- **Performance:** quick-entry save under 500 ms server time; dashboard under 1.5 s with 5 years of data.
- **Mobile-first:** usable at 360 px width, on 3G/4G, with one hand; installable as a PWA; drafts survive loss of connection.
- **Reliability:** automated encrypted backups, point-in-time recovery, a weekly automated restore test, and a documented restore runbook.
- **Security:** doc 11.
- **Auditability:** everything audited; no hard delete of financial data.

## 7. Development quality rules (binding)
No hardcoded financial data or business constants; no fake or placeholder functionality; no button without a working backend; no money calculation outside the ledger and metric registry; no frontend-only module; server-side validation and authorisation on every action; reconciliation tests in CI; backups with tested restore; private, encrypted document storage; complete audit trail.

## 8. Out of scope initially
PF/ESI payroll, e-invoice IRN, e-way bill, Tally XML export (Excel exports in MVP), native apps (PWA instead), multi-company consolidation UI, WhatsApp/SMS notifications, OCR of bills.

## 9. Product-level acceptance criteria
1. Trial balance balances for any date and any book.
2. Σ site profit (after allocation) + unallocated overhead = business profit.
3. Cash book for every cash/bank account: closing(D) = opening(D) + in − out = opening(D+1).
4. Owner capital, drawings, loans, reimbursements and owner personal expenses never change business profit.
5. An owner-paid business expense changes business cost exactly once and increases "payable to owner" by the same amount.
6. Stock purchases affect site cost only when consumed; transfers between sites don't change total cost.
7. Labour advances are not cost; wages are cost when earned.
8. For every site: closure-report profit − (receivable movement) + (payable movement) − (closing stock) ± advances = cash surplus/deficit. The bridge is shown in the report and tested.
9. Simple-mode screens contain no accounting vocabulary (automated check).
10. A Site Supervisor cannot read or write any data of a site not assigned to them (authorisation test matrix).
11. Every mutation is in the audit log, and the hash chain verifies.
12. Restore of the latest backup to a clean server passes all reconciliation checks.

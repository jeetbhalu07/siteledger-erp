# 08 — Accounting & Financial Calculation Rules

Version 2 (2026-12-08). Items marked **⚠ CA** need confirmation by the business's Chartered Accountant before they are enabled in production (see doc 15).

## 0. Principles
1. **The ledger is the single source of financial truth.** Every business event becomes one balanced journal entry, posted by `ledger.postVoucher()` in the same DB transaction as its source document.
2. **Users record intents, not entries.** The UI captures a *transaction intent* (e.g., `EXPENSE_PAID`, `OWNER_PAID_EXPENSE`, `WAGE_PAYMENT`). A **posting template** in code turns intent + configuration into journal lines. Templates refer to **account roles** (e.g., `OWNER_CURRENT`, `GST_INPUT_CGST`), never to account codes. The `AccountRoleMap` table resolves each role to a real account, and it is created from the legal-structure CoA template.
3. **Configuration, not constants.** Rates, limits, percentages and account choices come from config tables (effective-dated). Changing a policy never rewrites posted history.
4. **Every money figure is defined once.** Reports, dashboards, site pages and the closure report all read from the **metric registry** (§8).
5. **Accounting assumptions that are hard to undo are gated.** The legal-structure template, the GST scheme and the revenue/WIP policy are chosen in the setup wizard and are locked for an FY once the first voucher is posted in it. Changing them requires an FY-boundary migration that an accountant performs and the system audits.

## 1. Books
| Book | Purpose | In business reports? |
|------|---------|---------------------|
| `BUSINESS` | Company's statutory/management books | Yes |
| `OWNER_PERSONAL:<ownerId>` (optional, per owner) | Owner's own pocket money: personal cash/bank and personal expenses, including what the owner spends on the business from personal funds | **Never.** Shown only in that owner's personal summary |

When an owner pays a business expense from personal money, two **linked** entries are created in one transaction: the business-book entry (cost + payable to owner) and, if the personal book is enabled, a personal-book entry (receivable from business, paid from personal bank/cash). The UI counts this as one transaction, which gives "every rupee" tracking without mixing the books.

## 2. Chart of accounts — generated from templates
Common skeleton (codes illustrative; the actual codes come from the template):
```
ASSETS        Cash-in-hand (office, one per supervisor imprest) · Bank & UPI clearing
              Trade receivables · Retention receivable · Unbilled revenue (contract asset)*
              Inventory – materials · Advances (supplier, contractor, labour)
              GST input (if GST) · TDS receivable (if TDS) · Fixed assets · Deposits
LIABILITIES   Trade payables · Wages payable · Client advances · GST output* · TDS payable*
              Loans (bank/NBFC) · Expenses payable
INCOME        Contract revenue · Change-order revenue · Other income
DIRECT COST   Labour (direct) · Labour (thekedar supply) · Material consumed · Sub-contract
              Machinery · Transport · Site misc. · Material wastage
INDIRECT      Office rent · Salaries · Office expenses · Vehicle · Travel/food · Professional fees
              Bank charges · Interest · Depreciation · Misc.
(*) created only when the related policy is enabled
```
Owner/equity section by legal structure (each owner account is tagged with the owner's party):

| Account role | Proprietorship | Partnership / LLP | Private Limited |
|-------------|----------------|-------------------|-----------------|
| `OWNER_CAPITAL` | Proprietor's Capital | Partner's Capital (per partner) | **Share Capital** (equity; changes only through allotment — Advanced mode) |
| `OWNER_CURRENT` (business owes owner / owner owes business) | Proprietor's Current A/c | Partner's Current A/c (per partner) | **Director's Loan / Payable to Director** (liability) ⚠ CA |
| `OWNER_DRAWINGS` | Drawings | Partner's Drawings | *Not applicable.* Money taken by a director must be either remuneration (expense, Advanced mode) or recorded as receivable from the director, which is **restricted under Companies Act s.185** ⚠ CA. The UI blocks "withdrawal" for Pvt Ltd and asks the accountant to classify it |
| `OWNER_LOAN` (formal loan) | Loan from Proprietor (often merged into capital) | Loan from Partner | Unsecured Loan from Director ⚠ CA (deposit rules) |
| Profit appropriation at FY close | Net profit → Capital | Interest on capital, partner remuneration (per deed, s.40(b)) ⚠ CA, then balance in profit-share ratio → partners' capital/current | Net profit → Retained earnings (Reserves & Surplus) |
| Partner capital mode | — | **Fixed** (current A/c takes drawings & profit) or **Fluctuating** (all to capital) — configurable ⚠ CA | — |

## 3. Posting templates (intent → entry)
Notation: `Dr ROLE [dims] / Cr ROLE`. Dimensions: `site`, `party`, `costHead`, `owner`. Every expense entry also stores `paidVia` (BUSINESS_CASH, BUSINESS_BANK, IMPREST, OWNER, CREDIT) and `paidBy` (custodian user / owner party). The posting engine derives these from the credit line, which is how "who paid" reports work with no second calculation.

### 3.1 Everyday money (Rojmel)
| Intent (user sees) | Entry |
|-------------------|-------|
| Money out — site expense (cash/bank/UPI/imprest) | Dr DIRECT_COST[site, head] / Cr CASH·BANK·IMPREST |
| Money out — office expense | Dr INDIRECT_COST / Cr CASH·BANK |
| Expense taken on credit | Dr cost / Cr TRADE_PAYABLE[party] |
| Money in — other income | Dr CASH·BANK / Cr OTHER_INCOME |
| Move money: cash ↔ bank, give cash to supervisor, bank → bank | Dr destination / Cr source (no P&L) |

### 3.2 Owner intents (resolved through the §2 role table, so they are correct for each structure)
| Intent | Entry | Business P&L effect |
|-------|-------|--------------------|
| Owner put money into business | Dr CASH·BANK / Cr OWNER_CAPITAL[owner] *(Pvt Ltd: Cr OWNER_LOAN unless share allotment)* | none |
| Owner took money for personal use | Dr OWNER_DRAWINGS[owner] / Cr CASH·BANK *(Pvt Ltd: blocked → accountant classifies)* | none |
| Business paid owner's personal bill | same as above | none |
| **Owner paid a business expense from own pocket** (purchase, transport, misc., any category) | Dr cost[site, head] / Cr OWNER_CURRENT[owner] (+ personal-book mirror) | cost counted once |
| **Owner paid labour from own pocket** | Dr WAGES_PAYABLE[worker] / Cr OWNER_CURRENT[owner] — wages were already a cost when earned | none at payment |
| **Owner paid a supplier/contractor bill** | Dr TRADE_PAYABLE[party] / Cr OWNER_CURRENT[owner] | none (cost booked on the bill) |
| **Owner bought material for site, no bill entered yet** | Dr INVENTORY[site] *or* DIRECT_COST[site, material] (as chosen) + GST input if eligible / Cr OWNER_CURRENT | cost once (on consumption, if stocked) |
| Company reimbursed owner | Dr OWNER_CURRENT[owner] / Cr CASH·BANK | none |
| Owner lent money (formal loan) | Dr BANK / Cr OWNER_LOAN[owner] | none |
| Business repaid owner loan | Dr OWNER_LOAN / Cr BANK (+ Dr INTEREST if any) | interest only |
| Owner's own personal expense from own pocket | personal book only: Dr PERSONAL_EXPENSE[cat] / Cr PERSONAL_CASH·BANK | none — not in business books |

**Open decision ⚠ (doc 15 C-3):** whether an owner-paid business expense is *repayable to the owner* (OWNER_CURRENT, the default proposed because the requirement asks for "outstanding amount payable to each owner") or *treated as additional capital*. A per-owner setting can toggle the credit role between OWNER_CURRENT and OWNER_CAPITAL; this has no effect on P&L either way.

**Outstanding payable to owner X** = balance of OWNER_CURRENT[X] + OWNER_LOAN[X] (credit = business owes owner). Capital is shown separately; it is not "payable".

### 3.3 Loans (external)
Disbursement: Dr BANK / Cr LOAN. EMI: Dr LOAN (principal) + Dr INTEREST / Cr BANK — the split comes from the schedule or is entered by the user.

### 3.4 Labour
Wage calculation per wage type (all parameters come from the resolved `WageRuleSet` + `WageRate` effective on the date):
| Wage type | Earned amount per entry |
|-----------|------------------------|
| DAILY | rate × dayFactor(status) + OT |
| HOURLY | rate × hoursWorked + OT hours × rate × otMultiplier |
| MONTHLY | rate × (payableDays / periodDays) — payableDays from attendance incl. paid holidays/weekly offs per rule; accrued at month end or pro-rata in a wage run |
| PIECE_RATE | Σ qty × piece rate from `PieceWorkEntry` |
| CONTRACT (work order) | handled as contractor bill against agreement (§3.6), not attendance |

- `dayFactor`: PRESENT 1, HALF_DAY = `rule.halfDayFactor`, ABSENT 0, PAID_LEAVE per rule, HOLIDAY_WORKED = `rule.holidayWorkedMultiplier`, PAID_HOLIDAY (not worked) = `rule.paidHolidayFactor` (0 if unpaid).
- OT: `rule.otMode` = MULTIPLIER → hours × (dailyRate / rule.standardHours) × rule.otMultiplier; FIXED → hours × rule.otFixedRate.
- Rule resolution order (most specific wins): worker → category → site → company; effective-dated.
- The computed amount and the rule-set version are **frozen on the attendance row**, so later rule changes never alter past wages.

| Event | Entry |
|------|------|
| Wages earned (wage run accrual) — direct worker | Dr LABOUR_DIRECT[site] / Cr WAGES_PAYABLE[worker] |
| Wages earned — thekedar-supplied worker | Dr LABOUR_THEKEDAR[site] / Cr TRADE_PAYABLE[thekedar] (+ commission line per `LabourContractorTerms`) |
| Advance to worker/thekedar | Dr ADVANCE_LABOUR[party] / Cr CASH·BANK·IMPREST·OWNER_CURRENT |
| Wage payment with recovery | Dr WAGES_PAYABLE (gross) / Cr ADVANCE_LABOUR (recovered) / Cr CASH·… (net) |

### 3.5 Purchases & inventory (weighted average per location)
| Event | Entry |
|------|------|
| Purchase into stock (store/site) | Dr INVENTORY[location] + Dr GST_INPUT (only if GST regular & eligible) / Cr PAYABLE or CASH… |
| Purchase consumed directly at site | Dr MATERIAL_CONSUMED[site] + GST_INPUT / Cr … (no stock entry) |
| GST not creditable (unregistered, composition, blocked) | GST is included in the cost of the material/expense |
| Issue / consumption | Dr MATERIAL_CONSUMED[site] / Cr INVENTORY[site] @ WAC |
| Transfer A → B | Dr INVENTORY[B] / Cr INVENTORY[A] @ WAC(A) |
| Wastage / count shortage | Dr MATERIAL_WASTAGE or CONSUMED[site] / Cr INVENTORY (approval) |
| Return to supplier | Dr PAYABLE / Cr INVENTORY / Cr GST_INPUT |

### 3.6 Vendors & contractors
Bill: Dr cost or INVENTORY + GST_INPUT / Cr PAYABLE / Cr TDS_PAYABLE (if TDS enabled & applicable). Advance: Dr ADVANCE_VENDOR / Cr BANK. Adjust: Dr PAYABLE / Cr ADVANCE. Payment: Dr PAYABLE / Cr BANK·CASH·OWNER_CURRENT.

### 3.7 Clients & revenue (default policy: invoice-based)
| Event | Entry |
|------|------|
| Advance from client | Dr BANK / Cr CLIENT_ADVANCE[client, site] |
| RA / final / change-order bill | Dr RECEIVABLE (net) + Dr RETENTION_RECEIVABLE + Dr TDS_RECEIVABLE / Cr CONTRACT_REVENUE[site] / Cr GST_OUTPUT (if GST) |
| Adjust advance | Dr CLIENT_ADVANCE / Cr RECEIVABLE |
| Receipt | Dr BANK·CASH / Cr RECEIVABLE |
| Retention released | Dr BANK / Cr RETENTION_RECEIVABLE |
| Write-off / discount (approval) | Dr BAD_DEBT·DISCOUNT / Cr RECEIVABLE |

### 3.8 Machinery
Rent/fuel/repair at site → Dr MACHINERY[site] / Cr … ; general → indirect. Owned-equipment internal hire (optional) → Dr MACHINERY[site] / Cr INTERNAL_EQUIPMENT_RECOVERY (nets to zero business-wide). Depreciation → Advanced-mode journal (automation later).

## 4. Anti-double-counting rules (enforced by code, DB and tests)
1. Purchase into stock ≠ cost; only consumption is cost. A bill line has exactly one `deliverTo`.
2. Paying a bill or wages ≠ cost; it settles a liability. When a Rojmel "money out" selects a party that has open bills, the UI turns it into "pay against bill".
3. Owner-paid business expense is cost **once** (expense line), and the credit goes to the owner's account. When an owner pays wages or a bill, the posting is to the liability, not to cost.
4. Labour advance is an asset until recovered.
5. Capital, drawings, loans (principal), reimbursements and internal transfers never touch income or expense accounts — **DB constraint:** entries with intent in the owner/transfer group may not contain INCOME or EXPENSE lines, except for intents explicitly marked `affectsPnL`.
6. Client advance is not revenue until it is adjusted against a bill.
7. Creditable GST is never revenue or cost.
8. Overhead allocation and WIP projections are reporting overlays, not postings (unless the WIP accrual policy is enabled — §6, posted and auto-reversed).
9. One active posting per source document (`unique(sourceType, sourceId) WHERE status = POSTED`).
10. Personal-book entries never appear in business reports (book filter is mandatory in the report engine API, not optional).

## 5. Site metrics & P&L formulas (defined once in the metric registry)
```
RevisedContractValue   = Contract.value + Σ approved ChangeOrder.amount
BilledRevenue          = Σ CONTRACT_REVENUE + CHANGE_ORDER_REVENUE for site (accounting)
ReceivedFromClient     = Σ receipts allocated to site (+ site advances)
ClientOutstanding      = RECEIVABLE + RETENTION_RECEIVABLE balances for site's invoices − unadjusted advances
ActualCost(head)       = Σ DIRECT_COST lines by cost head + direct INDIRECT lines tagged to site
ActualCost             = Σ heads
CostByPayer            = ActualCost grouped by JournalEntry.paidVia / paidBy (owner, supervisor, office, credit)
BudgetRemaining(head)  = Budget(head) − ActualCost(head)
BudgetUsed%            = ActualCost / Budget  → warning ≥ policy.budget.warnPct, overrun ≥ 100%
EstimateToComplete     = per policy.site.etcMethod:
                           BUDGET_REMAINING (default): Σ max(Budget(head) − Actual(head), 0)
                           PERFORMANCE: Actual / progress% − Actual  (when progress ≥ policy min)
                           MANUAL: supervisor/owner estimate per head
EstimatedCostAtCompletion (EAC) = ActualCost + EstimateToComplete
GrossProfit (current)  = BilledRevenue − ActualDirectCost
NetProfit (current)    = GrossProfit − direct overheads − AllocatedOverhead
ProjectedFinalProfit   = RevisedContractValue − EAC − projected overhead share
Margin%                = profit / revenue × 100 (null if revenue = 0)
UnbilledWork (estimate)= progress% × RevisedContractValue − BilledRevenue  (management metric; ≥ 0 shown as "work done, not yet billed")
CashSurplus/Deficit    = cash actually received for site − cash actually paid out for site (incl. owner-paid amounts and advances)
DailyWorkforce(date)   = count(attendance PRESENT/HALF/OT at site on date)
```
Overhead allocation share: `policy.overhead.method` ∈ REVENUE · DIRECT_COST · ACTIVE_DAYS · MANUAL (default proposed: DIRECT_COST — a safe default because it is a reporting overlay and changes no postings).

## 6. Revenue recognition, work-in-progress and unbilled revenue policy
**Default (books):** revenue is recognised when an RA/final/change-order bill is raised. Costs are expensed to the site as incurred. Consequence: between bills, a site can show a temporary loss (cost incurred but not yet billed). To avoid misleading the owner:

- **Management view (always on):** the site page and the reports show *Unbilled work (estimate)* and *Projected final profit* next to the accounting profit, each clearly labelled.
- **Optional period-end WIP accrual (`policy.revenue.wipAccrual`, default OFF):** at month/FY end, an accountant runs "Unbilled revenue adjustment". It posts Dr UNBILLED_REVENUE (asset)[site] / Cr CONTRACT_REVENUE[site] for the certified/estimated value of unbilled work and **auto-reverses on day 1 of the next period**. Inputs: progress % (from milestones or engineer certification) × revised contract value − billed. Requires approval and is audited.
- **Statutory note ⚠ CA:** Indian accounting standard AS 7 (Construction Contracts) and Income-tax ICDS-III generally require revenue on construction contracts to be recognised on a **percentage-of-completion** basis, with an expected loss recognised immediately. Invoice-based books may therefore need year-end POC adjustments for statutory accounts/tax. The system supports this through the WIP accrual mechanism above plus an "expected loss provision" journal. **Whether to enable it, and how progress % is certified, is a critical decision for the business's CA** (doc 15 C-2).

## 7. Site closure report — content and the cash vs profit distinction
Four clearly separated, colour-coded blocks; every line is a metric-registry value:

**A. Contract & work** — original contract value; additional work approved/completed (change orders); revised contract value; billed to date.

**B. Accounting profit (earned − spent, accrual basis)** — revenue recognised; cost by head (labour direct/thekedar, material consumed, sub-contract, machinery, transport, site misc., wastage); direct overheads; allocated overhead; gross profit; **net profit/loss**; margin %; budget vs actual per head with **overrun heads highlighted**.

**C. Cash position (money actually in/out)** — total received from client; total paid out for site (by payer: each owner, supervisor imprest, office cash/bank); **cash surplus/deficit**.

**D. Still open** — receivable from client (incl. retention, TDS to claim); payable to suppliers/contractors/workers; payable to each owner for this site's expenses; unused material at site (qty and value) and its disposition.

**Owner block** — amount each owner spent on this site (by category) and amount still payable to them.

**Reconciliation bridge (shown and tested):**
`Net profit + allocated overhead (not site cash) − receivables still open + payables still open (incl. owner payable, wages payable) − closing stock at site − unrecovered advances paid + unadjusted client advances ± GST/TDS timing = Cash surplus/deficit`
(All "open" balances are measured over the site's life, so their opening balance is zero.)

Answers to the owner's 16 questions map one-to-one to these lines (see doc 07 J12 for the layout).

Closure checklist: no pending drafts/approvals; all attendance accrued; stock at site = 0 or disposed (transfer/return/write-off); final bill raised or reason recorded; change orders billed or cancelled; equipment de-allocated; open liabilities acknowledged. Close → frozen snapshot, site status CLOSED, DB trigger blocks postings. Reopen → Owner/Super Admin + reason + step-up auth; prior snapshots retained.

## 8. Metric registry (no duplicate calculations)
`src/modules/reports/metrics/` holds one function per metric, e.g. `siteActualCost({siteId, from, to, by?})`. Each metric:
- is implemented once (SQL over `journal_line` with dimension filters, plus quantity tables where needed);
- has a stable key (`site.actualCost`), a description and en/gu labels;
- is used by dashboard, site 360, reports, closure and exports alike;
- has unit tests and is covered by the invariant tests (doc 12).
ESLint `no-restricted-imports` stops UI/routes from importing Prisma for money queries; they must use the registry.

## 9. Cash & bank books
Opening(D, A) = Σ(Dr−Cr) on A before D. Closing = opening + in − out. Day close records counted cash against the ledger's expected cash; **a difference is recorded and shown only** (N9 unresolved, ADR-0040): nothing is posted, adjusted or assumed — no shortage expense, excess income, suspense, owner liability or wage deduction. Any correction is a normal entry through the approval path. Back-dated entries and reversals into a counted day are allowed (period lock only); the count is flagged and must be reopened and counted again (N10). A day close never locks a period. Each supervisor imprest and the business cash are separate accounts. The owner's personal cash exists only in the personal book.

## 10. Financial statements & FY
Income statement; balance sheet (current-year profit computed until FY close); cash flow (indirect; reconciled to Δcash+bank); trial balance. FY close posts closing entries per legal-structure template (§2); periods lockable monthly; FY lockable.

## 11. Numeric rules
Decimal only; HALF_UP to 2 dp at line level; tax per line; CGST = SGST = round(taxable × rate / 2) for intra-state, IGST for inter-state (state codes from company/party); display `₹12,34,567.89` (`en-IN`), Gujarati locale optional digits.

# 02 — Business Requirement Analysis

## 1. Current state (assumed — confirm in doc 15)
- Daily Rojmel book maintained by hand at office or by supervisor; cash given to supervisors as "imprest" and spent at site.
- Attendance in a register per site; wages paid weekly (often Saturday) in cash, with advances in between.
- Material bought on credit from local suppliers, bills kept in files; some material delivered directly to site.
- Client payments by cheque/NEFT/cash; advances common.
- Owner frequently pays business expenses from personal money or personal accounts, and takes money out for personal use — mixed in the same book.
- P&L per site computed in Excel after completion; often missing items (owner-paid expenses, unpaid wages, leftover material).
- A CA does the statutory books separately (Tally or similar) at year end.

## 2. Pain points → system answer
| Pain point | System answer |
|-----------|---------------|
| Owner money mixed with business money | Owner sub-ledger: capital, current account, drawings, loan — separate from P&L |
| Site profit known only at the end, and wrong | Every journal line carries a site dimension → real-time site P&L |
| Supervisor cash not reconciled | Supervisor imprest/petty-cash accounts with daily closing & physical count |
| Leftover material ignored in profit | Perpetual inventory per site; closure requires stock disposition |
| Advances to labour forgotten | Advance is an asset ledger per worker, auto-recovered from wages |
| Duplicate counting in Excel | Single posting engine; reports read only from the ledger (doc 08) |
| Lost bills | Photo attachments on every voucher, stored in S3 |
| No control on who spends | Approval workflow + limits per role |

## 3. Gaps & ambiguities found in the brief
These are needed for a correct design; questions are in doc 15.
1. **Single business or multiple companies/firms?** (Many owners run a proprietorship + a partnership.) Affects tenancy and chart of accounts.
2. **Ownership structure** — proprietor, partners (multiple capital accounts), or Pvt Ltd (share capital, director loans)? "Owner" accounting differs.
3. **Revenue recognition** — on RA bills raised (invoice-based) or by percentage of completion? Recommendation: invoice-based for books, POC shown as a *management* metric.
4. **GST registration** — regular, composition, or unregistered? Works contract GST rate (12%/18%)? Is reverse charge relevant?
5. **TDS** — does the business deduct TDS on contractor payments (194C) or suffer TDS from clients? Needs TDS ledgers.
6. **Retention money** — do clients hold retention (e.g., 5–10%) until defect liability period ends? Common in construction; must be tracked as a separate receivable.
7. **Labour contractors (thekedar)** — are workers paid directly or through a labour contractor who is paid in bulk? Both need support.
8. **Supervisor imprest** — do supervisors hold cash floats? Need per-person cash accounts.
9. **Salaried staff** — monthly salaried employees (supervisors, office) vs daily-wage labour?
10. **Overhead allocation method** — by revenue share, by direct cost share, by site-days, or manual %?
11. **Opening balances / migration** — go-live date, historical data to import (open sites, outstanding parties, stock)?
12. **Tally integration** — does the CA need an export to Tally (XML) for statutory filing?
13. **Units & materials** — standard list (cement bags, steel kg/tonne, sand brass/CFT, bricks nos.)?
14. **Hosting** — on-premise PC, Indian VPS, or cloud (AWS Mumbai)? Data residency preference?
15. **Approvals** — which transactions need owner approval and above what amount?
16. **Offline use** — do sites have poor connectivity requiring offline attendance/expense capture?
17. **Notifications** — WhatsApp/SMS reminders for client dues, wage summaries?
18. **Number of users and sites** — sizing.

## 3a. Status after owner review (2026-12-08)
Owner confirmed: single company (multi-company ready), configurable legal structure, 1..n owners, optional GST/TDS, invoice-based revenue with a WIP policy, direct + thekedar labour, five wage types, configurable OT/half-day/holiday rules, INR, Apr–Mar, IST, gu/en, UX-first with Simple/Advanced modes, full owner money tracking. Classification of every open question: doc 15.

Additional statutory considerations surfaced in review (need CA input, doc 15):
- AS 7 / ICDS-III percentage-of-completion requirement for construction contracts vs invoice-based books.
- Pvt Ltd: director withdrawals/loans (Companies Act s.185), director deposits rules.
- Partnership: interest on capital and remuneration limits (Income-tax s.40(b)); fixed vs fluctuating capital.
- Composition GST: no input credit; cannot collect tax on invoice.
- Books retention: 8 years.

## 4. Key business rules (draft, to confirm)
> v2 note: every numeric value below is now a **configurable policy default** seeded in the setup wizard, not a code constant.
- Financial year 1 April – 31 March; vouchers numbered per FY per type (`PAY/2026-27/000123`).
- A site belongs to exactly one client and one contract; change orders amend contract value.
- Attendance: Present = 1 day wage; Half-day = 0.5; OT paid per hour at `wage/8 × OT multiplier` (default 1.0, configurable per worker).
- Wages accrue daily (cost recognised on the day worked) and are settled weekly or ad hoc.
- Expenses entered by Data Entry / Supervisor need approval above a configurable limit before posting; below the limit they post immediately but remain reviewable.
- Material issued to a site is costed at weighted average cost at issue time.
- Completed sites (work done) remain open for financial entries until **Closed** after reconciliation.

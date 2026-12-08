# 07 — User Journeys

Version 2 (2026-12-08). All journeys J1–J10 run in **Simple mode** unless noted; the user never sees accounting terms.

## Q1. Supervisor — "Money out" in 10–15 s (primary journey)
Tap **+** → **Money out** → type `2500` → tap chip **Diesel** → site already "Shanti Nagar" → payer already "My cash" → **Save** → toast "₹2,500 Diesel · Shanti Nagar · from your cash. Cash left: ₹7,450" + [📷 Add bill] [Undo].

## Q2. Owner — "I paid from my pocket"
**+** → **I paid** → "For the business" → chip **Transport** → Site **Shanti Nagar** → `4,000` → Save → "Business now owes you ₹18,400". Paying labour: **I paid** → "Labour wages" → pick worker(s) → amounts prefilled from pending wages → Save (settles wages; no extra cost).

## Q3. Owner — personal spend (optional personal book)
**+** → **I paid** → "Personal" → category **Household** → `1,200` → Save. Shown only in the owner's own summary; never in business reports.

## Q4. Office — material purchase
**+** → **Material bought** → supplier "Jalaram Traders" (recent) → "Cement OPC 53" (recent) → `100 bags × 380` → to Site stock → "Pay later" → 📷 bill → Save.

## Q5. Client paid / Pay contractor
**+** → **Client paid** → "Patel Residency" → `1,50,000` → Bank → preview "Clears RA Bill 3 (₹1,20,000); ₹30,000 kept as advance" → Save.

## J1. Supervisor — morning attendance (mobile, < 2 min)
1. Opens app → lands on **My Site Today** (only assigned sites).
2. Taps **Attendance** → list of workers allocated yesterday pre-filled as Present.
3. Toggles Absent / Half-day, enters OT hours, adds a new worker by search or quick-register (name, phone, category, wage).
4. Worker from another site? Search finds them; marking here = transfer for the day (conflict warning if already marked elsewhere today).
5. Save → attendance rows with frozen wage rate; daily labour cost visible.

## J2. Supervisor — site expense from imprest
1. **+ Expense** (floating button) → amount, category (Cement unloading, Tea/food, Diesel…), auto-site, mode = My Cash (imprest), photo of bill.
2. Below limit → posts immediately (Dr Site cost / Cr Imprest). Above limit → Submitted for approval; owner gets notification.
3. Evening: **Close my cash** → system balance shown, enters counted cash → difference flagged.

## J3. Data entry operator — office Rojmel
1. **Rojmel** page for today: opening balances per cash/bank, entries table, closing.
2. Keyboard-first quick entry row: date → IN/OUT/TRANSFER → category → site → party → mode → amount → note → Enter.
3. If party has open bills, prompt: "Pay against bill(s)?" → allocation dialog.
4. Recurring items due today shown at top: "Post office rent ₹25,000?" → confirm.
5. End of day: print/export the daily Rojmel PDF.

## J4. Owner — morning review (desktop/mobile)
1. **Dashboard**: cash/bank, today's spend, receivables, payables, alerts (Site X at 92% of budget; 3 approvals pending; client Y overdue 45 days).
2. **Approvals** inbox → approve/reject with comment (bulk approve).
3. Drills into Site X P&L → cost head breakdown → ledger lines → attached bill photo.

## J5. Owner — personal vs business money
1. **Owner → New transaction**, chooses type with plain-language cards:
   - "I put money into the business" (capital)
   - "I took money for myself" (drawing)
   - "I paid a business expense from my pocket" → asks category + site
   - "Business paid my personal expense" (drawing)
   - "I lent money to the business" / "Business repaid me"
   - "Business reimbursed me"
2. Owner ledger shows: capital, current account, drawings, loan — and "Business owes you / you owe business" net.

## J6. Accountant — supplier bill & payment
1. **Vendors → New bill**: supplier, their bill no (duplicate check), date, lines (material from master, qty, rate, GST), deliver-to (Central store / Site stock / Consume at site), TDS if applicable, attach PDF.
2. Post → payable + stock/cost entries.
3. Later **Pay** → choose bills, adjust advances, bank account → payment voucher; prints payment advice.

## J7. Supervisor — material receipt & consumption
1. Delivery arrives → **Material → Receive** against the bill (or "bill pending" GRN placeholder, Phase 7).
2. Weekly **Consumption** entry: material, qty used → posts cost at WAC. Or monthly stock count → system computes consumption = opening + receipts − closing.
3. Transfer leftover to another site → transfer note.

## J8. Accountant — weekly wages
1. **Labour → Wage run**: period (e.g., Sun–Sat), site(s) → preview per worker: days, half-days, OT, gross, advance balance, suggested recovery, net.
2. Post accrual → then **Pay** (bulk cash or per-worker UPI/bank) → payslips printable (Gujarati).

## J9. Accountant / Owner — client billing
1. **Site → Billing → New RA bill**: work done this bill (by milestone % or BOQ items), less previous bills, retention %, GST, TDS by client → invoice PDF.
2. Record receipts; allocate against invoices; advances auto-adjust per rule.
3. **Receivables ageing** → follow-up reminders.

## J10. Sales — lead to site
Lead → follow-ups → site visit note/photos → quotation (versioned) → won → contract with payment milestones → **Create site** (prefilled client, value, budget from quotation cost estimate).

## J11. Accountant — bank reconciliation
Import statement CSV → auto-match by amount ± date window & reference → manually match remainder → create missing entries (bank charges, interest) inline → reconciled balance vs book balance report.

## J12. Owner — site closure
Site → **Close site** → checklist with live status and fix links → draft closure report → confirm (step-up auth) → PDF archived; site locked. Reopen requires reason.

Closure report layout (answers the owner's questions, doc 08 §7):
| Question | Block | Metric |
|---|---|---|
| Original contract worth? | A | contract.value |
| Additional work completed? | A | approved change orders / billed CO revenue |
| Money earned? | B | revenue recognised |
| Money actually received? | C | received from client |
| Money spent? | B (cost) and C (cash paid) | actual cost · cash paid out |
| How much did each owner spend? | Owner block | cost by payer = owner X |
| Labour / materials / machinery & transport? | B | cost by head |
| Which expenses exceeded budget? | B | heads with actual > budget |
| Still receivable? | D | client outstanding incl. retention |
| Still payable? | D | payables + wages + owner payable |
| Unused material? | D | site stock qty/value |
| Final recognised profit/loss? | B | net profit |
| Final cash surplus/deficit? | C | cash in − cash out |
| Final margin? | B | net margin % |
Bridge from profit to cash shown at the bottom.

## J13. Super Admin — setup
Company profile, GST, financial year, chart of accounts review, bank & cash accounts, users & roles, site access, approval limits, opening balances wizard (parties, stock, cash/bank, owner capital).

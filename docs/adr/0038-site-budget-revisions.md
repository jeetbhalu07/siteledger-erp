# ADR-0038 — Site budgets are approved, frozen revisions by cost head

Status: Accepted (2026-12-10, Phase 2 PR 2).

## Context
Phase 2 needs an original site budget, revisions with history, an approval workflow, effective dates and warning levels.
Full variance analysis, projected profit and estimate-to-complete are Phase 7 and must not appear yet.

## Decision
- **`site_budget_revision`**: one row per version of a site's budget (`revision_no` 1 = original), with `effective_from`, a reason (required from revision 2), status DRAFT → PENDING_APPROVAL → APPROVED | REJECTED, the preparer, the submitter and the decider, and the total.
- **`site_budget_line`**: amount per cost head (`NUMERIC(18,2)`, ≥ 0), unique per revision and cost head.
- **One open revision per site.** A new revision cannot take effect before the latest approved one.
- **Approval** needs `budget.approve` (owner/super admin), is never by the preparer (app rule + DB CHECK `site_budget_revision_sod`), and sending back needs a note. Every step is audited.
- **Frozen history.** Once APPROVED or REJECTED a revision cannot change (trigger `site_budget_revision_freeze`); lines change only while DRAFT (`site_budget_line_guard`); no DELETE grant.
- **Current budget** = the latest approved revision. **Spent** comes from the metric registry (`siteSpendByCostHead`): posted EXPENSE lines of the business book for the site, grouped by the cost head of the entry's category, net of reversals. Drafts and pending entries do not count.
- **Warning levels** are the owner policy `budget.warningThresholds` (OWNER_DECISION). Without it no level is shown; 80 %/100 % appear only as suggestions. Comparison is exact Decimal arithmetic.
- **Permissions**: `budget.read` (owner, accountant, super admin — not supervisors, since budgets are commercial information), `budget.manage` (prepare/send/take back), `budget.approve`. Out-of-scope sites answer "not found".

## Consequences
- No profit, variance or cost-to-complete figures in Phase 2; those arrive with Phase 7 on top of these revisions.
- A sole owner who prepares a budget needs a second person to approve it.

# ADR-0034 — Categories map to account roles and cost heads, never to account codes

Status: Accepted (2026-12-10, Phase 2).

## Decision
- **`cost_head`:** per organization. Code, en/gu name, kind (LABOUR, MATERIAL, SUBCONTRACT, MACHINERY, TRANSPORT, OTHER_DIRECT, OVERHEAD), sort, active.
- **`entry_category`:** per organization.
  - en/gu name, icon, direction (IN/OUT);
  - an **account** chosen from the organization's chart (an account id, resolved and validated at use; the template role is kept as provenance);
  - optional cost head; `requires_site`; sort; active;
  - a **status: DRAFT → APPROVED**.
- **Only APPROVED categories can be used to record** an entry. Drafts may be saved with a draft category, but recording re-checks that the category is approved and its account is usable.
  - Approving a category's mapping needs `category.approve` (owner/super admin) and is audited. It is a financial decision, so it is never automatic.
- **Starter list.** The setup step "Categories" offers a list of draft starter categories: material, labour, transport, machinery hire, fuel, site utilities, site administration, professional services, miscellaneous, client receipts, other receipts. Each is pre-mapped to a template **role** where one exists. Nothing is created until the user chooses, and everything created is DRAFT. No category or mapping is seeded silently.
- **Changes.** A category used by a posted entry keeps its account (the account cannot change, because history must stay explainable). Name, order, icon and active state can change. A different mapping means a new category.
- **Reconciliation.** Every category kind has a reconciliation test: the posted lines equal the category's account and cost head, and the site appears only on profit-and-loss lines.

## Consequences
- The organization's chart and the CA approval (gate G1) are still needed before anything is recorded for the real contractor. Categories can be prepared before that.

## Implementation notes (PR 2, 2026-12-10)
- The starter list is offered on `/settings/categories` instead of a wizard step (plan §9 D8). Starters are 15 categories and 7 cost heads; each maps to a template role and is created as DRAFT.
- Accounts a category may not use: cash/bank (that is a transfer), owner funding (owner entries, G1/G3), construction revenue (bills only). Money in never maps to an expense, money out never to income, and a cost head fits only an expense (`categoryAccountProblem`).
- DB enforcement: `entry_category_mapping` trigger blocks changing the account or cost head once a POSTED/REVERSED entry uses the category, and blocks an approved category whose mapping changes in place; `entry_category_approved` CHECK requires the approver and time; no DELETE grant (turn off instead).
- Restricted ("office only") categories are offered only to users who see all sites.
- Entries keep `category_id`, `party_id`, `payment_mode` and `site_id` on the voucher; recording re-checks that the category is APPROVED and active and that its account is on a line.


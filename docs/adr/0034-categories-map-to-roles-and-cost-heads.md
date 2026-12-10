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

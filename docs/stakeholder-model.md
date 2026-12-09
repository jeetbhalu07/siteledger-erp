# Stakeholder and ownership model

Status: built in Phase 1 (business requirements update, 2026-12-09). Policy values are **not** decided here; see `docs/phase-1-decision-gate.md` (Q1, Q2, Q5).

## Facts we have
- The first contractor has **multiple owners**. The exact count, their roles and their shares are not confirmed.
- The legal structure is **unknown**. Multiple owners do **not** imply a partnership: a company, an LLP, or a proprietorship with family members who hold no ownership are all possible.

## Record (`business_owner`, shown as "People in the business")
| Field | Meaning | Derived from anything? |
|---|---|---|
| name, name (gu), phone, email, address, notes | Contact information | — |
| role | `TO_BE_CONFIRMED`, `PROPRIETOR`, `PARTNER`, `DESIGNATED_PARTNER`, `DIRECTOR`, `SHAREHOLDER`, `OTHER` | — |
| recordStatus | `DRAFT` → `CONFIRMED` | — |
| effectiveFrom / effectiveTo | When the person held this position | — |
| isActive | Turned off instead of deleted (DB trigger forbids delete) | — |
| linkedUserId | Optional app user **of the same organization** (composite FK to membership) | — |
| ownershipPct | Legal ownership % | **No** |
| agreedCapital | Agreed capital contribution (a commitment, not a balance) | **No** |
| profitSharePct | Profit-sharing ratio % | **No** |
| lossSharePct | Loss-sharing ratio % | **No** — never copied from profit share |
| managementAuthority, financialAuthority | `NONE` / `JOINT` / `SOLE` (recorded; app permissions still govern access) | **No** |

None of these values is computed from another, and none is a money balance. Balances (capital, amounts owed to the owner, drawings, loans) exist only in the ledger.

## Lifecycle and rules
1. People can be recorded as **drafts** at any time, including while the legal structure is `UNDECIDED` (role `TO_BE_CONFIRMED`). Drafts create no accounts and no entries.
2. **Confirm** needs a decided structure and a role that fits it (`ROLES_FOR`). A proprietorship can have only one confirmed proprietor. Changing the role of a confirmed record returns it to draft.
3. Chart provisioning creates per-person accounts (capital, current, drawings, optional loan; for a company: payable-to-director and optional loan) only for **confirmed, active** people whose role carries accounts (`ACCOUNT_ROLES`). Shareholders share the single share-capital account.
4. Activation needs a complete register: no active drafts, plus only these structure checks:
   - proprietorship: exactly one proprietor;
   - partnership/LLP: at least two partners, profit shares present and totalling 100%, loss shares either absent or complete and totalling 100%;
   - company: at least one director;
   - ownership %: if recorded, not over 100%.
   These checks are arithmetic or role counts. Anything beyond them (capital mode, interest on capital, remuneration, allocation) is a CA policy and is not enforced or applied.
5. After activation, the financial fields of a confirmed record (role, %, agreed capital) are locked; contact data stays editable. Every change is audited.

## Owner money (entries)
| Entry (intent) | Lines | Needs |
|---|---|---|
| Owner brings money (`OWNER_CAPITAL_IN`) | cash/bank ↑, owner capital ↑ | G1; not for a company |
| Owner withdraws (`OWNER_DRAWINGS`) | owner drawings ↑, cash/bank ↓ | G1; not for a company |
| Owner paid a business expense (`OWNER_PAID_EXPENSE`) | expense ↑, owner current (PAYABLE) or capital (CAPITAL) ↑ | G1 + G3 (Q5) |
| Business repays the owner (`OWNER_REIMBURSE`) | owner current ↓, cash/bank ↓ | G1 + G3 with PAYABLE |

Only confirmed, active people can be used. No automatic profit distribution exists; it waits for an approved allocation policy.

## Owner-wise figures (`src/modules/reports/metrics/owners.ts`)
These are read from the ledger per person and kept separate: contributions, owner-funded expenses, reimbursements received, outstanding reimbursements, withdrawals, capital balance and loan balance. Profit/loss allocation is `null` (not configured). Nothing is netted into one balance. The Phase 3 owner reports will use these functions.

## Privacy
- Business books (organization roles and permissions) are separate from personal books.
- A database check (`book_personal_not_enabled`) keeps personal books from existing until the Phase 3 privacy controls (separate explicit authorization per owner, no business-role access) are built and verified.
- Business-to-personal links will be auditable relationships, never shared books.
- Stakeholder records are tenant-isolated by RLS. Tested: cross-tenant reads, confirmations and edits are refused.

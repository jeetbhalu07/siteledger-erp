# ADR-0030 — Stakeholder model: drafts, independent ownership fields, ledger-only balances

Status: Accepted (2026-12-09, Phase 1). Details: `docs/stakeholder-model.md`.

## Decision
- Owners, partners, directors, shareholders and others are rows of `business_owner`. Each has a `DRAFT`/`CONFIRMED` record status and an `UNDECIDED`-compatible role `TO_BE_CONFIRMED`.
- Legal ownership %, agreed capital, profit share, loss share, management authority and financial authority are separate columns. None is derived from another. DB checks enforce the ranges only.
- No money balance is stored on the stakeholder. Owner-wise figures are computed from role-mapped ledger accounts (`reports/metrics/owners.ts`), and capital, current, drawings and loan are never netted together.
- Records are never deleted (trigger); they are deactivated. A linked user must be a member of the same organization (composite FK).
- Automatic profit distribution is out of scope until an allocation policy is approved.

# ADR-0029 — Configurable business setup, policy registry and activation gate

Status: Accepted (2026-12-09, Phase 1). Extends ADR-0009 (policy settings).

## Context
SiteLedger will serve many contractors. For the first one, the legal structure, owner count, GST status, accounting policies and migration strategy are not yet known (decision gate Q1–Q10). The product must stay usable without assuming any of them.

## Decision
1. **Policy registry** (`src/modules/setup/policy-registry.ts`) classifies every setting:
   - `ORG_SETTING`, `CA_POLICY`, `OWNER_DECISION` or `OPERATIONAL`;
   - with its gate (G1–G6), whether activation locks it, and an optional *suggestion* that is shown but never applied.
   Infrastructure decisions (hosting, retention, keys) are not tenant settings.
2. **Explicit "not decided yet"**: legal structure `UNDECIDED` and GST `{status: "UNDECIDED"}`. They are stored so the wizard can show that the question was considered. They are never read as any legal form or as registered/unregistered. They keep the chart template from being chosen, keep G1/G4 closed, and block activation.
3. **Setup status** reports, for each of the 9 steps:
   - state: done / todo / undecided / optional;
   - who it waits on: owner or CA;
   - whether it blocks financial activation.
4. **Activation** (`activateAccounting`) requires:
   - profile;
   - a decided structure;
   - a complete stakeholder register;
   - a decided GST status;
   - FY month plus a created FY;
   - a cash/bank account;
   - a provisioned chart **and** a recorded CA approval of it.
   It locks the hard policies (`lockOnActivation`, plus `coa.provisioned`). Until then, nothing posts to the ledger; non-financial features keep working.
5. Owner entries depend on gates G1/G3. Opening balances depend on G6. Product support for an option never closes a gate.

## Consequences
The wizard can be saved half-finished and resumed. Policies are recorded per organization with an audit trail and an effective date, so future tenants answer the same questions themselves.

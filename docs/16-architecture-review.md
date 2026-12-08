# 16 — Architecture Review (2026-12-08)

A review of the v2 design for financial correctness, usability, scalability, security and implementation risk. Each finding names its mitigation and the place where that mitigation is now specified.

## 1. Financial correctness
| # | Finding | Severity | Mitigation | Where |
|---|--------|---------|-----------|------|
| F1 | Invoice-based revenue can show misleading interim site losses and may not meet AS 7 / ICDS-III for statutory books | High | Management "unbilled work" and projected profit always shown; optional auto-reversing WIP accrual; CA decision C-2 | 08 §6, 15 C-2 |
| F2 | Owner accounting differs by legal structure (Pvt Ltd has no drawings; s.185 limits) | High | Role-based templates per structure; Pvt Ltd withdrawals blocked from Simple mode and sent to the accountant; CA decision C-1 | 08 §2–3.2 |
| F3 | Owner-paid wages/bills could be double-counted as expense | High | Templates post owner payments to the liability (wages/trade payable), not to cost; test invariant 10 | 08 §3.2, 12 |
| F4 | Personal spending leaking into business reports | High | Separate personal books + mandatory book filter in the report engine API + DB book-consistency trigger + isolation test | 08 §1, 05, 12 |
| F5 | Duplicate calculations drifting between dashboard, reports and closure | Medium | Metric registry as the only calculation layer; lint rule; parity test | 08 §8, 12 |
| F6 | Policy/rate changes silently rewriting history | High | Effective-dated policies, locking of hard policies, rule version frozen on attendance | 05, 08 §0 |
| F7 | WAC costing errors under concurrent issues | Medium | SERIALIZABLE transactions for stock moves + retry; `stock_balance` CHECK; property tests | 03 §5, 12 |
| F8 | Closure "cash vs profit" confusion | Medium | Four separated blocks + reconciliation bridge, tested | 08 §7 |
| F9 | Composition GST: no input credit and no tax on invoices | Medium | GST mode switch drives templates (GST added to cost; invoices without tax) | 08 §3.5 |
| F10 | Rounding differences (line vs total) | Low | HALF_UP at line level, totals from rounded lines, documented | 08 §11 |
| F11 | Partnership profit appropriation (interest on capital, remuneration) not automated in the MVP | Low | Manual Advanced-mode journal at FY end in the MVP; automation post-MVP | 13 §2 |

## 2. Usability
| # | Finding | Mitigation |
|---|--------|-----------|
| U1 | Accounting depth vs non-accountant users | Intent-based quick actions; Simple mode with a vocabulary guard; plain-language result sentences |
| U2 | The 10–15 s target can be missed on slow phones/networks | Optimistic UI + offline queue; minimal JS on quick screens; image upload after save; timing instrumentation |
| U3 | Category mapping complexity | Admin/accountant maps categories → account + cost head once; users only see chips |
| U4 | Gujarati quality | Native-speaker review of `gu` messages per phase; Noto Sans Gujarati; layout tested with longer strings |
| U5 | Corrections without accounting knowledge | "Cancel / Correct" creates reversal + new entry automatically; history shown as plain sentences |

## 3. Scalability & performance
Expected volume: about 300 workers × 300 days ≈ 90k attendance rows/year, and about 150k journal lines/year. PostgreSQL handles this easily with the indexes in doc 05. Risks: report queries over many years. Mitigations: composite indexes, date-bounded queries, optional materialized daily aggregates per site/head (refreshed by a job), and a 5-year performance seed in Phase 8. The app is stateless, so horizontal scaling is possible; multi-company can be added later through `companyId`.

## 4. Security
Main risks are insider fraud and data loss, rather than external attack. Covered by: approval rules, separation of duties (no self-approval), immutable ledger, hash-chained audit, day-close counts, step-up re-auth, 2FA for privileged roles, encrypted backups with automated restore tests, a private S3 bucket with short-lived URLs, and app-level encryption of PAN/bank data. Residual risk: an attacker with full server and DB superuser access could rewrite history. Partial mitigation: off-site backups and audit-hash anchoring (the daily root hash is shown on the admin page and can be exported to the owner).

## 5. Implementation risks
| Risk | Likelihood | Impact | Mitigation |
|-----|-----------|--------|-----------|
| Critical decisions (C-1…C-7) delayed | Medium | Blocks the Phase 1 seed / go-live | Engine built for all variants; decisions only select seeds |
| Scope size (~20 weeks) | High | Delayed value | Early production use after Phase 3; strict MVP cut list |
| Prisma limits for constraints/triggers | Medium | Weak DB safety | Raw-SQL migrations for triggers/checks; integration tests for each |
| Offline sync conflicts | Medium | Duplicate/lost entries | Idempotency keys; server is authoritative; conflict UI for attendance |
| Data migration quality | High | Wrong opening balances | Import templates with validation, dry-run, CA sign-off on the opening TB |
| User adoption | Medium | Parallel books continue | UX tests with real users, Gujarati training, the owner's dashboard as the motivator |
| Session continuity (claude-mem unavailable) | — | Lost context between sessions | CLAUDE.md, PROGRESS.md, HANDOVER.md, ADRs, frequent commits |

## 6. Verdict
The architecture is sound for the stated requirements, provided that: (1) C-1 and C-4 are answered before the Phase 1 seed; (2) C-2 is decided with the CA before client billing goes live; (3) the metric registry and posting-template disciplines are enforced from day one through lint rules and tests.

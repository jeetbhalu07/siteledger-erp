# Architecture Decision Records

| ADR | Title | Status |
|-----|-------|--------|
| [0001](0001-modular-monolith-on-next-js-postgresql.md) | Modular monolith on Next.js + PostgreSQL | Accepted |
| [0002](0002-double-entry-ledger-as-the-single-source-of-financial-truth.md) | Double-entry ledger as the single source of financial truth | Accepted |
| [0003](0003-site-party-cost-head-and-owner-as-ledger-line-dimensions.md) | Site, party, cost head and owner as ledger-line dimensions | Accepted |
| [0004](0004-immutable-posted-vouchers-corrections-by-reversal.md) | Immutable posted vouchers; corrections by reversal | Accepted |
| [0005](0005-perpetual-inventory-with-weighted-average-cost-per-location.md) | Perpetual inventory with weighted-average cost per location | Accepted |
| [0006](0006-overhead-allocation-and-projections-as-a-reporting-overlay.md) | Overhead allocation and projections as a reporting overlay | Accepted |
| [0007](0007-authorization-in-the-service-layer-with-site-scoping.md) | Authorization in the service layer with site scoping | Accepted |
| [0008](0008-intent-posting-template-account-role-accountrolemap.md) | Intent → posting template → account role → AccountRoleMap | Accepted |
| [0009](0009-effective-dated-policysetting-hard-policies-lock-after-first.md) | Effective-dated PolicySetting; hard policies lock after first posting | Accepted |
| [0010](0010-separate-owner-personal-books.md) | Separate owner personal books | Accepted |
| [0011](0011-metric-registry-as-the-only-money-calculation-layer.md) | Metric registry as the only money-calculation layer | Accepted |
| [0012](0012-simple-and-advanced-ui-modes-over-the-same-services.md) | Simple and Advanced UI modes over the same services | Accepted |
| [0013](0013-mobile-first-pwa-with-offline-draft-queue-in-mvp.md) | Mobile-first PWA with offline draft queue in MVP | Accepted |
| [0014](0014-invoice-based-revenue-by-default-with-optional-auto-reversin.md) | Invoice-based revenue by default with optional auto-reversing WIP accrual | Proposed — awaiting C-2 |
| [0015](0015-repository-documentation-as-project-memory.md) | Repository documentation as project memory | Accepted |
| [0016](0016-multi-tenant-isolation-with-postgresql-rls.md) | Organization isolation with PostgreSQL row-level security | Accepted |
| [0017](0017-credentials-auth-with-database-sessions.md) | Credentials sign-in with database-backed sessions and a two-step challenge | Accepted |
| [0018](0018-nextjs-cache-components.md) | Next.js 16 Cache Components and partial prerendering | Accepted |
| [0019](0019-csp-without-nonces.md) | Content Security Policy without nonces (hardened 2026-12-09) | Accepted |
| [0020](0020-proxied-encrypted-uploads.md) | Uploads proxied through the app and encrypted at rest | Accepted |
| [0021](0021-utc-database-sessions.md) | Database sessions run in UTC | Accepted |
| [0022](0022-native-postgres-for-development-and-infrastructure-isolation.md) | Native PostgreSQL for development; strict infrastructure isolation | Accepted |
| [0023](0023-secret-free-builds-and-bundled-worker.md) | Secret-free image builds, BuildKit and a self-contained worker bundle | Accepted |
| [0024](0024-nginx-edge-and-container-hardening.md) | Nginx edge configuration and container hardening | Accepted |
| [0025](0025-age-encrypted-backups.md) | Backups encrypted with age public keys | Accepted |
| [0026](0026-dependency-advisory-acceptance.md) | Dependency advisories: gate with a dated allowlist | Accepted |
| [0027](0027-ci-pipeline-and-release-workflow.md) | CI pipeline, runtime-image hardening, pull-request release workflow | Accepted |
| [0028](0028-ledger-write-path-and-database-guards.md) | Ledger write path, database guards, idempotency, gap-free numbering | Accepted |
| [0029](0029-configurable-business-setup-and-activation-gate.md) | Configurable business setup, policy registry, "not decided yet" states, activation gate | Accepted |
| [0030](0030-stakeholder-model.md) | Stakeholder model: drafts, independent ownership fields, ledger-only balances | Accepted |
| [0031](0031-migration-staging-and-provenance.md) | Source-independent migration staging with provenance | Accepted |
| [0032](0032-phase-1-accounting-screens.md) | Phase 1 accounting screens: plain-words UI, duplicate-submit keys, audited exports, upload route | Accepted |
| [0033](0033-rojmel-entry-is-the-voucher.md) | A Rojmel entry is the voucher (no second transaction table) | Accepted |
| [0034](0034-categories-map-to-roles-and-cost-heads.md) | Categories map to account roles and cost heads, never to account codes | Accepted |
| [0035](0035-offline-quick-entry-queue.md) | Offline quick-entry queue | Accepted |
| [0036](0036-report-rendering-pdf-excel.md) | Report rendering: print layout for PDF, minimal XLSX writer | Accepted |
| [0037](0037-supervisor-cash-imprest.md) | Supervisor cash (imprest) | Accepted |
| [0038](0038-site-budget-revisions.md) | Site budgets: approved, frozen revisions by cost head | Accepted |
| [0039](0039-entry-documents-approval-rules-recurring-drafts.md) | Entry documents, rule-based approvals and recurring drafts | Accepted |
| [0040](0040-daily-rojmel-day-close.md) | Daily Rojmel and day-end cash counts (record only) | Accepted |

New ADRs: copy the format, next number, add to this table. Superseded ADRs keep their file with status `Superseded by ADR-xxxx`.

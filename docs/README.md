# SiteLedger ERP — Documentation Index

Working name: **SiteLedger ERP** (rename freely). A construction site management, accounting, CRM and ERP system for an Indian construction business, replacing Excel sheets, physical registers and the daily Rojmel book.

Status: **Planning v2 — architecture conditionally approved (2026-12-08); 7 critical decisions open (doc 15).** No application code yet.

Start here each session: [HANDOVER.md](HANDOVER.md) → [PROGRESS.md](PROGRESS.md) → [/CLAUDE.md](../CLAUDE.md).

| # | Document | Purpose |
|---|----------|---------|
| 01 | [Product Requirements](01-prd.md) | What we build, for whom, scope per module, acceptance criteria |
| 02 | [Business Requirement Analysis](02-business-requirements-analysis.md) | Current manual process, pain points, gaps found in the brief |
| 03 | [Software Architecture](03-software-architecture.md) | Layers, tech stack, code layout, key design decisions |
| 04 | [ER Diagram](04-er-diagram.md) | Entity relationships (Mermaid) |
| 05 | [Database Schema](05-database-schema.md) | Prisma schema draft, constraints, indexes |
| 06 | [Module Dependency Map](06-module-dependency-map.md) | Which module depends on which, build order |
| 07 | [User Journeys](07-user-journeys.md) | End-to-end flows per role |
| 08 | [Accounting & Calculation Rules](08-accounting-rules.md) | Posting rules, P&L logic, anti-double-counting rules |
| 09 | [API Architecture](09-api-architecture.md) | Server actions, route handlers, conventions |
| 10 | [UI/UX Sitemap](10-ui-ux-sitemap.md) | Navigation, screens, design system |
| 11 | [Security Architecture](11-security-architecture.md) | AuthN, AuthZ, audit, data protection |
| 12 | [Testing Strategy](12-testing-strategy.md) | Unit, integration, E2E, accounting invariants |
| 13 | [Implementation Roadmap](13-implementation-roadmap.md) | Phase-wise plan with exit criteria |
| 14 | [Deployment Strategy](14-deployment-strategy.md) | Docker, Nginx, backups, monitoring |
| 15 | [Open Questions & Decision Register](15-open-questions.md) | Classified decisions; **critical items C-1…C-7** |
| 16 | [Architecture Review](16-architecture-review.md) | Correctness, usability, scalability, security, risk review |
| — | [ADRs](adr/README.md) | Architecture decision records |
| — | [Progress Tracker](PROGRESS.md) | Phase and decision status |
| — | [Session Handover](HANDOVER.md) | Current state & next steps |
| — | [Backup & Restore Runbook](runbooks/backup-restore.md) | Operational procedure |

## Environment inspected (2026-12-08)
- Project directory `/Users/jeet/ecstaticwebsite` — empty, not a git repository.
- Node.js 22.23, npm 10.9, Docker 29.10, PostgreSQL 16.14 (Homebrew), git 2.50. pnpm not installed (npm will be used, or pnpm via corepack).

# 11 — Security Architecture

## 1. Threat model (summary)
| Threat | Example | Control |
|-------|---------|---------|
| Insider fraud | Supervisor inflates expenses | Approval limits, mandatory bill photo above threshold, audit log, day-close counts, anomaly report (duplicate amounts/bills) |
| Tampering with history | Editing past entries to hide cash | Immutable postings (DB trigger), reversals only, period locks, append-only audit log |
| Privilege escalation | Supervisor reading other sites | Server-side authz on every action/query, site-scoped query helpers, tests per role |
| Account takeover | Weak/shared passwords | Argon2id, lockout, optional TOTP 2FA (mandatory for Owner/Admin/Accountant), session revocation |
| Data loss | Disk failure, ransomware | Encrypted off-site backups, restore drills |
| Web attacks | XSS, CSRF, injection, IDOR | React escaping, CSP, Server Actions origin check, Prisma parameterised queries, ownership checks on every ID |
| File abuse | Malware upload | MIME/size allowlist, private bucket, presigned short TTL, `Content-Disposition: attachment` for non-images |

## 2. Authentication
- Auth.js v5, Credentials provider (email or phone + password), **database sessions** (revocable), cookie `HttpOnly; Secure; SameSite=Lax`, 12 h idle / 7 d absolute.
- Passwords: Argon2id (m=64MB, t=3, p=1), min 10 chars, breached-password check (k-anonymity, optional offline list).
- Lockout: 5 failures → 15 min lock; per-IP throttling at Nginx.
- TOTP 2FA (otplib) with recovery codes; required for privileged roles.
- Password reset by admin (no email infra required) or by email if SMTP configured.

## 3. Authorization
- **RBAC** permissions as strings `module.action` (e.g., `rojmel.create`, `rojmel.approve`, `accounts.journal.post`, `reports.pnl.view`, `site.close`, `site.reopen`, `settings.users.manage`).
- Default role matrix:

| Permission area | Super Admin | Owner | Accountant | Supervisor | Data Entry | Read-only |
|---|---|---|---|---|---|---|
| Settings/users | ✔ | ✔ | — | — | — | — |
| Dashboard (all) | ✔ | ✔ | ✔ | own sites | — | configurable |
| Rojmel create | ✔ | ✔ | ✔ | own sites | ✔ | — |
| Rojmel approve | ✔ | ✔ | up to limit | — | — | — |
| Attendance | ✔ | ✔ | ✔ | own sites | ✔ | view |
| Owner ledger | ✔ | ✔ | view | — | — | — |
| Journals / bank rec / GST | ✔ | ✔ | ✔ | — | — | view |
| Period lock / FY close | ✔ | ✔ | month lock | — | — | — |
| Site close / reopen | ✔ | ✔ | close prep | — | — | — |
| Reports export | ✔ | ✔ | ✔ | own sites (ops) | — | configurable |

- **Phase 1 permissions (as built, `src/server/authz/permissions.ts` + `system-roles.ts`; enforced by `tests/integration/authz-matrix.test.ts`):**

| Permission | Used by | Super Admin | Owner | Accountant | Supervisor | Data Entry | Read-only |
|---|---|---|---|---|---|---|---|
| `business.setup` | Business setup wizard: profile, business type, people (create/edit/confirm/turn off) | ✔ | ✔ | — | — | — | — |
| `accounting.policy.manage` | GST status, record CA approval of the account list*, switch on accounts* | ✔ | ✔ | — | — | — | — |
| `period.manage` | Year start month, create year, lock/reopen months | ✔ | ✔ | ✔ | — | — | — |
| `cashbank.manage` | Cash and bank accounts | ✔ | ✔ | ✔ | — | — | — |
| `coa.read` / `coa.manage` | Account list view / create list, add or edit accounts | ✔ | ✔ | ✔ | — | — | — |
| `voucher.read` / `voucher.create` | Entries: view / draft (supervisors: their sites only, drafts; PR 2) | ✔ | ✔ | ✔ | ✔ | ✔ | — |
| `voucher.approve` / `voucher.post` / `voucher.reverse` | Entries: approve (never your own) / save / undo | ✔ | ✔ | ✔ | — | — | — |
| `import.run` | Register record sources, upload, map, validate, review | ✔ | ✔ | ✔ | — | — | — |
| `import.approve` | Approve and post an import | ✔ | ✔ | — | — | — | — |
| `reports.finance.read` | Money reports | ✔ | ✔ | ✔ | — | — | — |
| `site.read` | Sites: list and open (site-limited users: only assigned sites) | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `site.create` / `site.manage` | Add sites / change site record, status, change orders, documents, remove files | ✔ | ✔ | — | — | — | — |
| `site.progress` | Record progress, milestones and photos (assigned sites) | ✔ | ✔ | — | ✔ | — | — |
| `party.read` / `party.manage` | Parties: view (PAN/bank masked) / add, change, make inactive (full PAN/bank) | ✔ | ✔ | ✔ | read | ✔ | read |
| `category.manage` | Categories and cost heads: add, change, order, on/off, starter list (PR 2) | ✔ | ✔ | ✔ | — | — | — |
| `category.approve` | Approve a category's mapping (where its money goes) | ✔ | ✔ | — | — | — | — |
| `budget.read` / `budget.manage` | Site budgets: view / prepare, send, take back (PR 2) | ✔ | ✔ | ✔ | — | — | — |
| `budget.approve` | Approve or send back a budget (never your own) | ✔ | ✔ | — | — | — | — |
| `business.setup` (budget levels) | Set budget warning levels (owner decision N4) | ✔ | ✔ | — | — | — | — |

  \* needs a recent password + 2FA confirmation (step-up). Pages a user may not open render "not found".

  Phase 2 (PR 1) site rules: every action on an existing site checks site access first and answers "not found" for a site
  outside it; site photos/documents are readable only with access to the linked site (unlinked uploads: uploader only);
  contract value and change-order amounts are shown only with `site.manage` or `reports.finance.read`.

  Phase 1 screens and their checks (all server-side, `src/features/accounting/actions.ts` + route handlers; 20 actions × 6 roles in the matrix):

  | Screen / action | Permission(s) | Extra checks |
  |---|---|---|
  | Entries: save draft, change draft, send for approval, cancel, delete draft | `voucher.create` | Site-limited users act only on entries they prepared or that touch their sites; a site in the form must be one of theirs |
  | Entries: "Record" in the form | `voucher.create` + (`voucher.post`, or approval policy on) | Whole save rolls back if recording is refused |
  | Entries: approve / send back | `voucher.approve` | Never your own entry; reason required to send back |
  | Entries: record an approved/draft entry | `voucher.post` | Period open, accounting switched on, intent enabled |
  | Entries: undo | `voucher.reverse` | Reason + date + **step-up** |
  | Accounts: add/change, turn on/off | `coa.manage` | Built-in code fixed; group locked once used; accounts the app maps to roles cannot be turned off |
  | Account history | `reports.finance.read` | Non-cash/bank accounts only in the advanced view |
  | Cash & bank page | `reports.finance.read` | Bank branch and IFSC shown only with `cashbank.manage` |
  | Reports + CSV export | `reports.finance.read` (+ `ui.advanced` for trial balance, general ledger, journal register) | Export is rate-limited (60/10 min), audited (`report.export`) and formula-guarded |
  | Months: lock / reopen | `period.manage` | Lock needs confirmation; reopen needs a reason + **step-up** |
  | Old records: sources, upload, typed rows, columns, mark checked, cancel, keep for reference | `import.run` (advanced view) | Upload: same-origin, 2 MB / 5000 rows, content sniffing, rate limit 30/10 min |
  | Old records: approve | `import.approve` | Rows checked by a person first for typed/AI rows; AI rows need a different approver; possible duplicates must be acknowledged |
  | Old records: record opening balances | `import.approve` + `voucher.post` | **Step-up**; gate G6 (approved migration plan, cutover date), accounting switched on, no earlier entries | Personal books do not exist yet. They will need separate, explicit per-owner authorization (Phase 3); no business role grants it.
- **Site scoping**: users with `allSites=false` get `siteScope = assigned IDs`; every query helper (`scopedWhere(ctx)`) injects `siteId IN scope`; entries with no site (office overheads) are hidden from site-scoped users.
- Approval limits per user; segregation: a user can't approve their own entry.
- Owner-personal data (drawings, personal register) restricted to Owner/Super Admin.

Package 4 (2026-12-11, ADR-0037/0040): permissions `rojmel.read`, `cash.close` (supervisor, accountant, owner, super admin) and `cash.close.review` (accountant, owner, super admin). Cash/bank visibility: every account only for users on every site with `reports.finance.read`; others see only the cash they hold, and only its holder (or a user on every site) may use a supervisor cash account in an entry. Counts: reviewer ≠ submitter (app + DB CHECK), append-only with frozen figures, no delete, stale figures refused, every action audited (`cash.close.submit/review/reopen`, `cash.custody.create`). Count photos (`cash-count-document`) are readable only by users who can see that cash account; downloads audited. Cash counts never post (N9) — enforced by database triggers in both orders (counts and entries never share a transaction; marks in `guard_tx`, which the app role cannot read or write) and checked by `verify:db`, `reconciliationChecks` and `verify:ledger`. Supervisor cash is default-deny on approve, record and reverse too: a user who does not see every site cannot act on an entry that uses someone else's supervisor cash (`cash_custody_not_yours`).

Package 3 (2026-12-10, ADR-0039): entry documents (`entry-document`) are readable only by users who can see the entry (or the uploader while unlinked); every download is audited (`file.download`). All image uploads have location/camera metadata removed server-side (whole-file walk; PNG/WebP chunk allow-list; data after the image end dropped), malformed images and images over 12 000 px / 50 MP are refused. PDFs are kept byte-for-byte (legal-retention suitability not reviewed). Imported opening balances are the only self-approval exception, enforced by the `voucher_import_provenance` trigger. Permissions `approval.rules.manage` (owner, super admin) and `recurring.manage` (owner, accountant, super admin). Approval: never by the creator or submitter (app + DB CHECK); stale approvals are refused at recording.

## 4. Audit
- `AuditLog` row for every mutation, login/logout/failure, export, permission change, close/reopen — with before/after JSON diff, IP, request id.
- DB grants: app role cannot UPDATE/DELETE `audit_log`. Optional hash-chain (`prevHash`) for tamper evidence.
- Audit viewer with filters; exportable.

## 5. Data protection
- TLS 1.2+ at Nginx (Let's Encrypt), HSTS.
- Encryption at rest: disk/volume encryption on host; app-level AES-256-GCM for PAN, bank details, TOTP secrets (key from env/secret file, rotatable).
- S3 bucket private; server-side encryption; presigned URLs 5 min.
- Backups encrypted (age/GPG) before leaving host.
- Secrets via `.env` files with 600 perms or Docker secrets; never committed.
- PII minimisation: ID proofs only when needed; retention policy configurable.

- **Offline entry queue (Package 5, ADR-0041):** IndexedDB, per person and organization, **not encrypted by the app** and not a security boundary on a shared browser. It holds entry fields, display labels, photos and (own device only) the form's choices — never passwords, one-time codes, MFA secrets, cookies or tokens. Cleared at sign-out (unsent entries only after the person chooses "delete"); kept after a session expiry until the same person signs in. The service worker caches only the cookie-less public offline page and static files. The sync endpoint (`/api/offline/sync`) requires a same-origin request, runs the full `defineAction` pipeline, is rate-limited per user, answers `no-store`, and only ever makes drafts; the server re-checks the owner, session, organization, membership, permission, site, supervisor cash, accounts, category, month and duplicates. Residual risks (device access, eviction, loss) are in ADR-0041.

## 6. Application hardening
- Security headers: CSP (nonce-based), `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` (camera allowed for self only), frame-ancestors none.
- Server Actions: Next.js origin checks + `allowedOrigins` config.
- Input: Zod on server for every input; output encoding by React; no `dangerouslySetInnerHTML`.
- Dependency scanning (`npm audit`, Dependabot/Renovate), container image scanning (Trivy) in CI.
- Postgres: separate roles — `app` (DML on app tables), `migrator` (DDL), `backup` (read); no superuser for app; DB not exposed publicly.

## 7. Operational security
- Admin actions require re-auth (step-up) for: role changes, FY close, site reopen, bulk deletes of master data.
- Logs exclude secrets and full PAN/bank numbers.
- Incident runbook + restore procedure in doc 14.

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
| `voucher.read` / `voucher.create` | Entries: view / draft | ✔ | ✔ | ✔ | — | ✔ | — |
| `voucher.approve` / `voucher.post` / `voucher.reverse` | Entries: approve (never your own) / save / undo | ✔ | ✔ | ✔ | — | — | — |
| `import.run` | Register record sources, upload, map, validate, review | ✔ | ✔ | ✔ | — | — | — |
| `import.approve` | Approve and post an import | ✔ | ✔ | — | — | — | — |
| `reports.finance.read` | Money reports | ✔ | ✔ | ✔ | — | — | — |

  \* needs a recent password + 2FA confirmation (step-up). Pages a user may not open render "not found". Personal books do not exist yet. They will need separate, explicit per-owner authorization (Phase 3); no business role grants it.
- **Site scoping**: users with `allSites=false` get `siteScope = assigned IDs`; every query helper (`scopedWhere(ctx)`) injects `siteId IN scope`; entries with no site (office overheads) are hidden from site-scoped users.
- Approval limits per user; segregation: a user can't approve their own entry.
- Owner-personal data (drawings, personal register) restricted to Owner/Super Admin.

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

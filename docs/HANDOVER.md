# Session Handover

Update this at the end of every session. Newest entry on top.

---

## 2026-12-08 — Session 3: Phase 0 implementation (complete, awaiting sign-off)

**Done**
- All Phase 0 tasks on branch `phase-0/foundation` (see `docs/PHASE-0-COMPLETION-REPORT.md` for status per task, evidence and deviations).
- Tests: 30 unit, 107 integration (real Postgres), 7 E2E (incl. 100-screenshot UI matrix) — all pass.
- Security audit with evidence (`docs/security/phase-0-security-audit.md`); fixed a TOTP/recovery-code replay race (F-01).
- Production Docker stack built with BuildKit and smoke-tested at commit `9ea3fd1` (app 348 MB, worker 245 MB).
- Backup → destroy → restore drill passed; dev `backup:verify` passed.
- Infrastructure isolation guards after the Furniture ERP incident (`docs/incidents/2026-12-08-furniture-erp-docker-vm.md`).
- Docs: ADRs 0016–0026, runbooks (deployment, backup/restore, infrastructure isolation), UI review, test report, CLAUDE.md commands + isolation rules.

**Current state**
- App runs natively: `npm run start -- --port 3000` (production build) + `npm run worker`, against native PostgreSQL DB `siteledger`.
  The dev Super Admin ("Local Admin", org "Development Organization") has not signed in yet; first sign-in forces a password change + 2FA.
- Nothing pushed; no remote. `main` contains planning docs only.

**Waiting on the owner**
1. Manual review of the running app → Phase 0 sign-off → merge `phase-0/foundation` into `main`.
2. Approval to create a **private** GitHub repository and push, so CI (incl. image build, Trivy, smoke test) can run.
3. Furniture ERP (separate project): approval of the read-only diagnostic plan in the incident record. Do not touch it otherwise.
4. Answers to C-1…C-7 (C-1 and C-4 before Phase 1 seeds accounts).

**Next steps (only after approval)**
1. Push to a private remote, make CI green (rebuild images, run `scripts/smoke-stack.sh` in CI).
2. Phase 1 per doc 13: ledger mechanism, posting templates, metric registry, `verify:ledger` — no CoA/tax seed until C-1/C-4.
3. Phase 1 backlog from Phase 0: boundary lint plugin, `NumberSequence`, policy registry viewer, XSS payload E2E (F-03), recovery-code HMAC (F-04), `audit_verify` org check (F-05).

**Known issues** — see completion report §18 (CI not run; images not rebuilt since `9ea3fd1`; dev timestamps before UTC fix; 11 GB free disk).

---

## 2026-12-08 — Session 2: Planning v2 after owner review

**Done**
- The owner conditionally approved the architecture (ledger, site dimensions, owner ledger, inventory, immutable vouchers, PostgreSQL, modular monolith).
- All planning docs updated to v2 per the owner's 8-point review: configurable business setup (no hardcoded assumptions), UX-first Simple/Advanced modes with quick actions (10–15 s target), full owner money tracking with legal-structure-aware accounting and separate personal books, site 360, closure report with cash vs profit separation, the extended report dimensions, and development quality rules.
- The 23 open questions were classified (doc 15): 7 critical decisions C-1…C-7 remain.
- Added: `CLAUDE.md`, `docs/PROGRESS.md`, this file, ADRs 0001–0015, `docs/16-architecture-review.md`, `docs/runbooks/backup-restore.md`.
- Git initialised with `.gitignore`; initial commit on `main`.

**Current state**
- No application code yet; the repo contains docs only.
- Waiting on: (1) owner approval of the v2 plan to start Phase 0; (2) answers to C-1…C-7 (Phase 0 needs none of them).

**Next steps**
1. When the owner approves → create branch `phase-0/foundation` and run Phase 0 tasks 0.1–0.17 (doc 13 §4), ticking `PROGRESS.md`.
2. Record answers to critical decisions in `PROGRESS.md` and `15-open-questions.md`; turn C-2 into an ADR update (ADR-0014).
3. Before Phase 1: CA review of the CoA templates (C-1e).

**Known issues / notes**
- The claude-mem plugin is unavailable (its auth expired); continuity depends on these docs and git history.
- pnpm is not installed; use npm (or enable corepack).

---

## 2026-12-08 — Session 1: Initial planning
- Inspected the environment (empty directory; Node 22, Docker 29, PostgreSQL 16, git available).
- Wrote planning docs v1 (01–15).

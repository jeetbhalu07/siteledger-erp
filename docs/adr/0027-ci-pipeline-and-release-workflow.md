# ADR-0027: CI pipeline, runtime-image hardening and the pull-request release workflow

- **Status:** Accepted
- **Date:** 2026-12-09

## Context
The repository was first pushed on 2026-12-09 to the **private** GitHub repository `jeetbhalu07/siteledger-erp` (owner approval).
The first CI runs exposed problems that local verification could not catch:
- missing generated route types on a clean checkout;
- a removed upstream action tag;
- an empty `public/` directory that git does not track;
- 35 HIGH/CRITICAL Trivy findings in the npm CLI bundled with `node:22-alpine`;
- runner disk exhaustion;
- workflow-level environment leaking into the production smoke stack;
- a secret scan that only covered the newly pushed commits.

GitHub branch protection (and rulesets) for private repositories needs a paid plan. The owner decided not to buy GitHub Pro and not to make the repository public.

## Decision
1. **Runtime images carry no package managers.** The `app` and `worker` images build from a `runtime` stage that removes npm, npx, corepack and yarn. The `tools` image removes them too and runs the project's own CLIs from `node_modules/.bin` (`prisma`, `tsx`). The smoke test asserts their absence in all three images. Rationale: the bundled npm ships its own vulnerable dependencies (even npm 12.2.3 still bundles a vulnerable `tar`), and nothing at runtime needs it.
2. **The tools image contains no Next.js build output.** It is built from `deps` plus the sources and the generated Prisma client (2.79 GB, previously 3.08 GB).
3. **CI builds once and tests what it scanned.** It uses the BuildKit `docker` driver. The smoke test reuses those exact images (`SMOKE_PREBUILT=1`) instead of rebuilding them.
4. **Every job has its own environment.** Test-database settings are scoped to the `verify` job. `smoke-stack.sh` unsets every variable `compose.prod.yml` interpolates, because compose prefers the shell environment over `--env-file`.
5. **Third-party CI code is pinned and verified.**
   - `aquasecurity/trivy-action` is pinned to the commit of the signed `v0.36.0` tag.
   - gitleaks 8.30.1 (the same version as the pre-commit hook) is downloaded from the official release and checked against its published SHA-256.
   - The scan runs over the **full history of all refs** on every run.
6. **Release workflow without branch protection:**
   - Work happens on `phase-N/<topic>` branches.
   - Each phase is merged into `main` only through a pull request, after CI is green on the PR's last commit and the owner approves it in writing.
   - Nobody pushes directly to `main`, force-pushes or deletes branches. The assistant never merges.
   - This is a process control, not a technical one. It is recorded in CLAUDE.md and must be re-evaluated if the plan changes or a second developer joins.

## Consequences
- **Thresholds stay as they were:** Trivy HIGH/CRITICAL with exit code 1 (fixed issues only); `npm run audit:check` fails on any high or critical advisory without an accepted exception, and no exceptions are currently accepted.
- **`main` is not technically protected.** A mistaken direct push would not be blocked. Mitigations: CI runs on every push to `main`, history is preserved in git, and the PR-only rule is in CLAUDE.md.
- **Image size:** the tools image is still large (full dependency tree). Slimming it further (a production-only dependency set for prisma and tsx) is a possible Phase 8 optimisation.

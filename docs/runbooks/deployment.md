# Runbook — Production deployment (single host, Docker Compose)

Status (2026-12-09): stack built, Trivy-scanned and smoke-tested with a self-signed certificate in CI on every push
(`scripts/smoke-stack.sh`, 18 checks). Not yet deployed to a real server — hosting is decision **C-7**.

## Components (`docker/compose.prod.yml`, project name `siteledger`)

| Service | Image / target | Notes |
|---|---|---|
| `db` | `postgres:16-alpine` | internal network only; first start creates `siteledger_owner`, `siteledger_app` and database `siteledger` (`docker/postgres/init-roles.sh`) |
| `migrate` | `Dockerfile` target `tools` | one-shot: `prisma migrate deploy` + pg-boss setup; app and worker start only after it succeeds |
| `app` | target `app` (Next.js standalone, 352 MB) | non-root, read-only root FS, `cap_drop: ALL`, healthcheck `/api/health`, 768 MB limit |
| `worker` | target `worker` (single bundle, 249 MB) | pg-boss jobs (audit chain verification 02:30 IST, cleanup 03:00 IST) |
| `nginx` | `nginx:1.27-alpine` | only published service (80 → 443 redirect, TLS 1.2/1.3, HSTS, rate limits, body limits) |

Runtime images (`app`, `worker`, `tools`) contain no npm/npx/corepack/yarn: the npm CLI bundled with the Node.js base
image carries its own vulnerable dependencies and is not needed at runtime. In the `tools` image the project's CLIs are on
`PATH` (`prisma`, `tsx`), e.g. `prisma migrate deploy`, `prisma db seed`.

Volumes: `db-data`, `app-storage` (encrypted files), `app-cache`. Networks: `internal` (no outside access), `public` (Nginx only).

## First deployment

```bash
# on the server, as the deploy user, in the repository checkout at the release tag
cp docker/env.production.example docker/.env.production && chmod 600 docker/.env.production
# fill in: APP_URL, POSTGRES_SUPERUSER_PASSWORD, OWNER_DB_PASSWORD, APP_DB_PASSWORD (openssl rand -hex 24),
#          AUTH_SECRET, ENCRYPTION_KEY (openssl rand -base64 32), TLS_CERT_DIR (fullchain.pem + privkey.pem)
docker compose -f docker/compose.prod.yml --env-file docker/.env.production up -d --build --wait
curl -fsS https://<domain>/api/health        # {"status":"ok","database":true,"storage":true,"jobs":true}

# create the first organization and Super Admin (temporary password; must be changed + 2FA at first sign-in)
docker compose -f docker/compose.prod.yml --env-file docker/.env.production run --rm \
  -e SEED_ORG_NAME="…" -e SEED_ORG_SLUG=… -e SEED_ADMIN_NAME="…" -e SEED_ADMIN_EMAIL=… -e SEED_ADMIN_PASSWORD="…" \
  migrate prisma db seed
```

Keep a copy of `docker/.env.production` (especially `ENCRYPTION_KEY` — files and 2FA secrets cannot be decrypted without it)
in the owner's password manager. Never commit it (`.env.*` is git-ignored).

## Updates

```bash
git fetch --tags && git checkout <new tag>
docker compose -f docker/compose.prod.yml --env-file docker/.env.production up -d --build --wait
```
The migrator runs first; migrations must be backward-compatible (expand → migrate → contract). Rollback: check out the previous tag and `up -d --build` (database restore only for corruption).

## Building images

- Preferred: CI (`.github/workflows/ci.yml`, job `images`: BuildKit build of app/worker/tools, Trivy scan of each, full-stack smoke test of the scanned images).
- Locally only in a dedicated SiteLedger Docker context: `DOCKER_CONTEXT=colima-siteledger scripts/docker-build.sh` (refuses other contexts and < 20 GB free disk; see `infrastructure-isolation.md`).

## Before go-live (open)

- Hosting, domain, TLS issuance/renewal (certbot), off-site backups and their schedule — C-7.
- Host hardening (doc 14 §7), monitoring and alerting (doc 14 §6).
- Backup job inside the compose network and a restore drill on the server.

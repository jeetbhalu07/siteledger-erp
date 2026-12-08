# 14 — Production Deployment Strategy

> **Phase 0 implementation status (2026-12-08).** The production stack exists and is smoke-tested: see
> [runbooks/deployment.md](runbooks/deployment.md). Differences from the plan below: development uses **native PostgreSQL**
> (no dev compose, ADR-0022); files use the app's encrypted **local** driver or any S3 service — no MinIO container (ADR-0020);
> the worker is a separate image built from the same Dockerfile (ADR-0023); one app replica for now. Backups: ADR-0025 and
> [runbooks/backup-restore.md](runbooks/backup-restore.md). Hosting (§1) is still decision C-7.

## 1. Target topology (single VPS — recommended start)
A 4 vCPU / 8 GB RAM / 160 GB SSD Linux VM in an Indian region (e.g., AWS Lightsail/EC2 Mumbai, DigitalOcean Bangalore, or E2E/Hostinger India). Final choice per doc 15.

```
Internet ─► Nginx (TLS, HSTS, gzip/brotli, rate limits, static cache)
              ├─► app (Next.js standalone, Node 22, 2 replicas behind Nginx upstream)
              └─► minio console (admin only, IP-restricted) [if self-hosted storage]
            app ─► postgres:16 (private network, volume on encrypted disk)
            app ─► minio (or managed S3/R2)
            backup (cron container) ─► pg_dump + WAL archive ─► off-site S3 (encrypted)
            worker (same image, `node worker.js`) — pg-boss jobs
```

## 2. Containers (`docker/compose.prod.yml`)
| Service | Image | Notes |
|--------|-------|------|
| nginx | nginx:1.27-alpine | certbot sidecar / acme.sh for Let's Encrypt |
| app | built multi-stage (`node:22-alpine`, non-root user, read-only FS, healthcheck `/api/health`) | `prisma migrate deploy` runs as a one-off `migrate` service before app start |
| worker | same image, different command | jobs |
| postgres | postgres:16-alpine | `shared_buffers=2GB`, WAL archiving on, no public port |
| minio | minio/minio | optional if using managed S3 |
| backup | custom alpine with pg_dump, wal-g, age | schedule below |

## 3. Environments
- **dev**: `docker compose up` (Postgres + MinIO) + `npm run dev`.
- **staging**: same compose on a small VM, anonymised copy of production data refreshed weekly; nightly E2E & restore drill.
- **production**: as above.

## 4. Release process
1. Merge to `main` → CI builds image tagged with git SHA, pushes to GHCR.
2. Deploy to staging automatically; smoke tests.
3. Manual promote to production: `docker compose pull && docker compose run --rm migrate && docker compose up -d app worker` (rolling: two app replicas restarted one at a time).
4. Migrations must be backward-compatible (expand → migrate → contract) so a rollback to the previous image is safe.
5. Rollback: redeploy previous tag; DB restore only for data corruption.

## 5. Backups & recovery
| What | How | Frequency | Retention |
|-----|-----|-----------|-----------|
| PostgreSQL full | wal-g base backup (or `pg_dump -Fc`) encrypted → off-site S3 | daily 02:00 IST | 30 daily, 12 monthly, 9 yearly (books must be kept 8 years under Indian law) |
| PostgreSQL WAL | continuous archiving | continuous | 14 days (point-in-time recovery) |
| Files (S3) | bucket versioning + replication / rclone sync to second provider | hourly | 90 days versions |
| Config & secrets | encrypted copy in owner's password manager | on change | — |

- Weekly automated **restore test** on staging (restore latest backup, run invariant checks, report result to admin dashboard).
- Targets: RPO ≤ 15 min, RTO ≤ 2 h. Written runbook: [runbooks/backup-restore.md](runbooks/backup-restore.md) — implemented and drilled from Phase 0 (dev) / Phase 1 (staging), not deferred.

## 6. Monitoring & alerting
- Uptime check (UptimeRobot / Better Stack) on `/api/health`.
- Logs: pino JSON → Docker log driver → Loki/Grafana or simply journald + logrotate at start.
- Errors: Sentry (self-hosted or SaaS — PII scrubbing on).
- Host: node-exporter/cAdvisor or provider metrics; alerts on disk > 80%, CPU, memory, backup failure, restore-test failure, TB imbalance job failure.

## 7. Hardening the host
SSH keys only, non-root deploy user, UFW (80/443/SSH from allowlisted IPs), fail2ban, unattended security upgrades, Docker rootless or userns-remap, time zone UTC on host (app handles IST), disk encryption.

## 8. Scaling path
Vertical scale first; then managed Postgres (RDS/Cloud SQL Mumbai) with read replica for reports; app replicas behind load balancer; S3 managed. No code change needed thanks to stateless app + DB sessions.

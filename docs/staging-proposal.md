# Staging environment proposal (decision C-7) — PROPOSAL ONLY

Status: **C-7 DEFERRED BY OWNER (2026-12-10).** Hosting expenditure authorized: INR 0. Deployment authorization: NONE. This proposal stays on file; nothing below is to be bought, provisioned or deployed until the owner approves C-7.
- Nothing has been provisioned, bought, configured or deployed.
- Prices are rough public list-price ranges as of late 2026, to be checked by the owner before buying. They are not quotes.

## Why staging is needed (Phase 2)
These tasks are blocked until a staging environment exists:
- offline quick entry tested on real phones (service workers need HTTPS);
- the moderated quick-entry test on supervisors' own phones at a site;
- photo upload over real mobile networks;
- the nightly restore drill and E2E run on a server (doc 14 §3).

Everything else in Phase 2 is developed and verified locally and in CI.

## Proposed topology (mirrors doc 14 §1, smaller)

| Item | Proposal |
|---|---|
| Server | One Linux VPS in an Indian region (Mumbai/Bangalore/Chennai): 2 vCPU, 4 GB RAM, 60–80 GB SSD, Ubuntu LTS. Used **only** for SiteLedger staging (isolation rule) |
| Deployment | The same container images CI builds and scans (Trivy gate), run with `docker/compose.prod.yml` under its own compose project. Images are pulled from the registry; nothing is built on the server. Deploys are triggered by hand after approval |
| Domain | A subdomain such as `staging.<owner-domain>`, or a separate cheap domain. Not indexed (`noindex`, basic-auth in front as a second lock) |
| HTTPS | Nginx edge (ADR-0024) with Let's Encrypt (free, auto-renew), HSTS |
| PostgreSQL | PostgreSQL 16 in its own container on the same VPS, with a data volume; app and owner roles as in production (RLS, grants) |
| App and worker | `web` + `worker` containers (non-root, no npm in the runtime image, ADR-0027) |
| Attachments | Encrypted local file store on the VPS volume (`STORAGE_DRIVER=local`, AES-256-GCM per file, ADR-0020). S3-compatible storage is optional later |
| Backups | Nightly `age`-encrypted `pg_dump` + file-store archive (ADR-0025), kept 14 days on the VPS |
| Off-site backups | The encrypted archives are copied to a second location: an S3-compatible bucket in another provider/region, or the owner's own NAS or drive (free). Only encrypted data leaves the server |
| Key custody | The **owner** holds the `age` private key (backup decryption) and the app's encryption key (`APP_ENCRYPTION_KEY`), offline (printed or password manager) and in two places. The server holds only the backup **public** key. Claude never sees these keys |
| Restore testing | Weekly scripted restore into `siteledger_restore_check` on the same VPS, plus the reconciliation checks (`verify:db`, `verify:ledger`); monthly restore to a fresh machine (manual) |
| Monitoring | `/api/health` checked by a free uptime monitor (email alert); container restart policy; disk-space alert at 80 %; logs kept 14 days |
| Data | **Synthetic or anonymised data only.** No real contractor data on staging unless the owner decides otherwise |
| Access | SSH key-only, no root login, firewall (22 from known IPs, 80/443), unattended security updates, fail2ban |

## Estimated monthly cost (to verify before purchase)

| Item | Low | Typical | Note |
|---|---|---|---|
| VPS, 2 vCPU / 4 GB, Indian region | ₹600 | ₹1,500–2,500 | depends on provider |
| Domain (if a new one is needed) | ₹0 | ~₹70–100 | ≈ ₹800–1,200 per year |
| Off-site backup storage (≤ 50 GB) | ₹0 (owner NAS/drive) | ₹100–300 | S3-compatible object storage |
| TLS certificate | ₹0 | ₹0 | Let's Encrypt |
| Uptime monitoring | ₹0 | ₹0 | free tier |
| **Total** | **≈ ₹600** | **≈ ₹1,700–2,900 per month** | |

## Decisions needed from the owner
1. Provider and region, or "use an office machine".
2. Domain or subdomain.
3. Who holds the server SSH key, the backup private key and the app encryption key (two people recommended).
4. Off-site backup target.
5. Approval to purchase. Claude will not buy or provision anything.
6. Whether staging may ever hold real data (recommended: no).

## Read-only VPS resource audit checklist (prepared, not run)

For later use **only with the owner's approval**, if the owner wants to know whether the existing VPS could host SiteLedger staging.
- **Do not connect to the server now.** Nothing here has been run.
- When it is run, it is read-only: no installs, restarts, config edits, firewall changes, container or volume changes, or package updates.
- Output is shared with the owner. Nothing is copied off the server except the summary.

| # | Area | What to look at (read-only commands, for example) | Why it matters |
|---|---|---|---|
| 1 | OS and uptime | `uname -a`, `cat /etc/os-release`, `uptime` | Supported Ubuntu LTS; pending reboots |
| 2 | CPU | `nproc`, `lscpu`, load averages in `uptime` | Headroom for web + worker + PostgreSQL |
| 3 | Memory | `free -h`, swap size | Staging needs ≈ 1.5–2 GB free in steady state |
| 4 | Disk | `df -h`, `df -i`, `du -sh /var/lib/docker` (if allowed) | ≥ 20 GB free for images, DB, files and 14 days of backups |
| 5 | Existing applications | `docker ps --format`, `systemctl list-units --type=service --state=running`, `ls /etc/nginx/sites-enabled` | Isolation rule: no shared containers, volumes, databases or compose projects |
| 6 | Database services | `systemctl status postgresql*`, `docker ps` for DB images, listening 5432 | Staging needs its own PostgreSQL 16 instance/container, never a shared database |
| 7 | Ports | `ss -tulpn` (read-only) | 80/443 ownership by an existing reverse proxy; conflicts |
| 8 | Reverse proxy | `nginx -T` (read-only dump) or Caddy/Traefik config listing | Whether a separate server block/subdomain can be added later without touching others |
| 9 | Backup capacity | Existing backup jobs (`crontab -l`, `/etc/cron.*`), free space, off-site target | Room for encrypted nightly dumps without displacing existing backups |
| 10 | Security configuration | `sshd -T` (key-only? root login?), `ufw status` / `nft list ruleset`, unattended-upgrades, fail2ban status | Minimum baseline for staging (doc 14) |
| 11 | Deployment isolation | Docker contexts/compose project names, users and groups, `/opt` and `/srv` layout | A dedicated user, directory, compose project and network for SiteLedger only |
| 12 | Monitoring and logs | `journalctl --disk-usage`, log rotation, existing uptime checks | Disk-full risk; alert path |

Decision rule for the owner: if items 3, 4, 5, 6 or 11 show contention or shared services, a separate small VPS is recommended over sharing the existing one.

# ADR-0024: Nginx edge configuration and container hardening

- **Status:** Accepted
- **Date:** 2026-12-08

## Context
Production runs on a single host with Docker Compose behind Nginx.

## Decision
- Nginx terminates TLS (1.2/1.3), adds HSTS, forwards the full `Host` (`$http_host`, needed for Next.js server-action Origin checks on non-443 ports) and overwrites `X-Forwarded-For` with the client address.
- Rate limits per IP: general; sign-in **POSTs only** (page loads from shared site-office IPs are not throttled); uploads. Body limit 1 MB, 4 MB on `/api/files`.
- Containers: non-root `node`, read-only root FS, `cap_drop: ALL`, `no-new-privileges`, memory limits; Postgres only on an internal network; only Nginx publishes ports.

## Consequences
- Verified by the full-stack smoke test (`scripts/smoke-stack.sh`, CI job `images`).

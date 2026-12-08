# ADR-0020: Uploads proxied through the app and encrypted at rest

- **Status:** Accepted
- **Date:** 2026-12-08

## Context
The roadmap planned presigned S3 uploads to MinIO. Presigning sends untrusted bytes straight to storage, skipping content sniffing, and MinIO is another container on an 8 GB laptop.

## Decision
- `POST /api/files` (same-origin check, session, rate limit, size limit) → magic-byte sniffing → per-purpose type/size/permission → AES-256-GCM encryption bound to organization and file id → storage driver.
- Drivers: `local` (development, single-server production) and `s3` (any S3-compatible service).
- `GET /api/files/:id` checks permission, decrypts, verifies SHA-256, serves with `nosniff` and a sandbox CSP.

## Consequences
- Max upload is small (2 MB today); larger media later may need streaming.
- S3 driver is implemented but not tested against a real service yet.

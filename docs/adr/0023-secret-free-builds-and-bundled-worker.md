# ADR-0023: Secret-free image builds, BuildKit and a self-contained worker bundle

- **Status:** Accepted
- **Date:** 2026-12-08

## Context
The first container build failed because the Prisma client was created at import time and `next build` needed runtime secrets. The worker image shipped all production `node_modules` (1.63 GB). The legacy Docker builder built every stage.

## Decision
- `db` is a lazy proxy: the client is created on first use. `next build` runs with no secrets; the build removes `.env` copied into `.next/standalone`.
- The worker is a single esbuild bundle (`dist/worker.mjs`, ~7 MB) with only native modules external; its image has no `node_modules` (245 MB).
- Images are built with BuildKit (`docker buildx`), which builds only the stages a target needs.

## Consequences
- Image sizes: app 348 MB, worker 245 MB, tools (migrator) ~3 GB (full toolchain; one-shot only).
- New top-level side effects that read env at import are not allowed in server modules.

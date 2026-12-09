# syntax=docker/dockerfile:1.7
# Multi-stage build. Targets:
#   app     – Next.js standalone server (non-root, read-only root filesystem friendly)
#   worker  – background jobs (pg-boss)
#   tools   – one-shot tasks: migrations, pg-boss setup, first-run seed
# No secrets are baked in: every runtime value comes from the environment.
ARG NODE_IMAGE=node:22-alpine

FROM ${NODE_IMAGE} AS base
RUN apk add --no-cache libc6-compat
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# ── runtime base: the Node.js image minus its bundled package managers ──
# npm, npx, corepack and yarn are build tools. The npm CLI bundled in the base image carries its own
# vulnerable dependencies (e.g. tar, cross-spawn; Trivy, CI 2026-12-09), and nothing at runtime needs it.
FROM ${NODE_IMAGE} AS runtime
RUN apk add --no-cache libc6-compat \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
           /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# ── all dependencies (build + tools) ──
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund

# ── build ──
FROM deps AS build
COPY . .
ENV NODE_ENV=production
# public/ holds optional static assets; git does not keep an empty directory, so make sure it exists for the app stage.
RUN mkdir -p public && npm run build

# ── one-shot tools (migrate / jobs:setup / seed) ──
# Sources + dependencies + generated Prisma client only: no Next.js build output (not used by migrations, jobs setup or
# the seed). Same package-manager removal as the runtime base; the project's own CLIs (prisma, tsx) run from node_modules/.bin.
FROM deps AS tools
COPY . .
RUN ./node_modules/.bin/prisma generate \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
           /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg
ENV NODE_ENV=production PATH=/app/node_modules/.bin:$PATH
USER node
CMD ["sh", "-c", "prisma migrate deploy && tsx --conditions=react-server scripts/jobs-setup.ts"]

# ── background worker (single self-contained bundle, no node_modules) ──
FROM runtime AS worker
ENV NODE_ENV=production SERVICE_NAME=worker
COPY --from=build /app/dist/worker.mjs ./dist/worker.mjs
USER node
CMD ["node", "--conditions=react-server", "dist/worker.mjs"]

# ── web application ──
FROM runtime AS app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build /app/public ./public
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
# Writable paths only: the Next.js cache and the encrypted file store.
RUN mkdir -p .next/cache /data/storage && chown -R node:node .next/cache /data/storage
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1
CMD ["node", "server.js"]

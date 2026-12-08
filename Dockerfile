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

# ── all dependencies (build + tools) ──
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund

# ── production-only dependencies (worker runtime) ──
FROM base AS prod-deps
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

# ── build ──
FROM deps AS build
COPY . .
ENV NODE_ENV=production
RUN npm run build

# ── one-shot tools (migrate / jobs:setup / seed) ──
FROM build AS tools
USER node
CMD ["sh", "-c", "npx prisma migrate deploy && npm run jobs:setup"]

# ── background worker ──
FROM base AS worker
ENV NODE_ENV=production
COPY package.json ./
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist/worker.mjs ./dist/worker.mjs
USER node
CMD ["node", "--conditions=react-server", "dist/worker.mjs"]

# ── web application ──
FROM base AS app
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

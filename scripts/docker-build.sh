#!/usr/bin/env bash
# Builds the SiteLedger production images locally, safely.
#   scripts/docker-build.sh [app|worker|tools ...]      (default: app worker)
# Refuses to run unless the active Docker context is a dedicated SiteLedger one (name starts with
# "siteledger"), so builds can never fill or disturb another project's Docker VM again
# (incident docs/incidents/2026-12-08-furniture-erp-docker-vm.md). Uses BuildKit (buildx).
set -euo pipefail
cd "$(dirname "$0")/.."
MIN_FREE_GB=${MIN_FREE_GB:-20}

CTX=$(docker context show 2>/dev/null || true)
if [[ ! "$CTX" =~ ^siteledger ]]; then
  cat >&2 <<MSG
Refusing to build: the active Docker context is '${CTX:-none}', not a dedicated SiteLedger context.
Create one (e.g. a separate Colima profile) and select it only for this build:
  colima start siteledger --cpu 2 --memory 3 --disk 20
  docker --context colima-siteledger ...   or   DOCKER_CONTEXT=colima-siteledger scripts/docker-build.sh
Production images are otherwise built by CI (.github/workflows/ci.yml).
MSG
  exit 1
fi

FREE_GB=$(df -g . | awk 'NR==2 {print $4}')
if (( FREE_GB < MIN_FREE_GB )); then
  echo "Refusing to build: only ${FREE_GB} GB free on this disk (need ${MIN_FREE_GB} GB). Docker VM disks grow on the host." >&2
  exit 1
fi

BUILDX=$(docker buildx version >/dev/null 2>&1 && echo "docker buildx" || echo "/opt/homebrew/lib/docker/cli-plugins/docker-buildx")
TARGETS=("${@:-app worker}"); [[ $# -eq 0 ]] && TARGETS=(app worker)
for t in "${TARGETS[@]}"; do
  [[ "$t" =~ ^(app|worker|tools)$ ]] || { echo "Unknown target $t" >&2; exit 1; }
  $BUILDX build --load --target "$t" -t "siteledger-$t:local" .
done
docker image ls --format '{{.Repository}}:{{.Tag}}\t{{.Size}}' | grep '^siteledger-'

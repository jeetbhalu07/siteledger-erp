#!/usr/bin/env bash
# Full production-stack smoke test: builds the images, starts Postgres + migrator + app + worker + Nginx (TLS)
# under the throwaway compose project "siteledger-smoke" with generated secrets and a self-signed certificate,
# checks it from outside, then removes the stack and its volumes.
# Runs in CI, or locally only in a dedicated SiteLedger Docker context (docs/runbooks/infrastructure-isolation.md).
set -euo pipefail
cd "$(dirname "$0")/.."
CTX=$(docker context show 2>/dev/null || true)
if [[ "${CI:-}" != "true" && ! "$CTX" =~ ^siteledger ]]; then
  echo "Refusing: Docker context '${CTX:-none}' is not a dedicated SiteLedger context (and not CI)." >&2; exit 1
fi
command -v docker-compose >/dev/null && DC=(docker-compose) || DC=(docker compose)

WORK=.smoke; rm -rf "$WORK"; mkdir -p "$WORK/tls"; chmod 700 "$WORK"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=localhost" \
  -keyout "$WORK/tls/privkey.pem" -out "$WORK/tls/fullchain.pem" 2>/dev/null
chmod 644 "$WORK"/tls/*.pem
cat > "$WORK/env" <<ENV
APP_URL=https://localhost:8443
POSTGRES_SUPERUSER_PASSWORD=$(openssl rand -hex 16)
OWNER_DB_PASSWORD=$(openssl rand -hex 16)
APP_DB_PASSWORD=$(openssl rand -hex 16)
AUTH_SECRET=$(openssl rand -base64 32)
ENCRYPTION_KEY=$(openssl rand -base64 32)
TLS_CERT_DIR=$PWD/$WORK/tls
ENV
# Compose gives the caller's environment precedence over --env-file: clear every variable the compose file
# interpolates, so only the generated smoke values above are used (a CI-wide APP_URL once leaked in this way).
for v in $(grep -oE '\$\{[A-Z0-9_]+' docker/compose.prod.yml | cut -c3- | sort -u); do unset "$v"; done
printf 'services:\n  nginx:\n    ports: !override ["8080:80", "8443:443"]\n' > "$WORK/override.yml"
C() { "${DC[@]}" -p siteledger-smoke -f docker/compose.prod.yml -f "$WORK/override.yml" --env-file "$WORK/env" "$@"; }
cleanup() { C down -v --remove-orphans >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT

# SMOKE_PREBUILT=1 (CI): use the images already built and Trivy-scanned in this job (tagged siteledger-{app,worker,tools}:latest)
# instead of building them a second time.
if [[ "${SMOKE_PREBUILT:-}" == "1" ]]; then
  for i in app worker tools; do docker image inspect "siteledger-$i:latest" >/dev/null || { echo "Missing image siteledger-$i:latest" >&2; exit 1; }; done
  C up -d --no-build --wait --wait-timeout 300
else
  C up -d --build --wait --wait-timeout 300
fi
FAIL=0
check() { if [[ "$2" == "$3" ]]; then echo "PASS  $1"; else echo "FAIL  $1 (expected '$3', got '$2')"; FAIL=1; fi; }
B=https://localhost:8443
check "migrator exited cleanly"          "$(docker inspect siteledger-smoke-migrate-1 --format '{{.State.ExitCode}}')" 0
check "health: db, storage, jobs ok"     "$(curl -sk $B/api/health)" '{"status":"ok","database":true,"storage":true,"jobs":true}'
check "http redirects to https"          "$(curl -s -o /dev/null -w '%{http_code}' http://localhost:8080/en/login)" 301
check "login page served"                "$(curl -sk -o /dev/null -w '%{http_code}' $B/en/login)" 200
check "signed-out home -> login"         "$(curl -sk -o /dev/null -w '%{http_code}' $B/en)" 307
check "HSTS header"                      "$(curl -skI $B/en/login | grep -ci '^strict-transport-security')" 1
check "CSP header"                       "$(curl -skI $B/en/login | grep -ci '^content-security-policy')" 1
check "oversized upload rejected"        "$(head -c 5000000 /dev/zero | curl -sk -o /dev/null -w '%{http_code}' -X POST --data-binary @- $B/api/files)" 413
check "unauthenticated upload rejected"  "$(curl -sk -o /dev/null -w '%{http_code}' -X POST -H "Origin: $B" -F x=1 $B/api/files)" 401
check "app runs as non-root"             "$(C exec -T app id -un)" node
check "worker runs as non-root"          "$(C exec -T worker id -un)" node
check "app root filesystem read-only"    "$(C exec -T app sh -c 'touch /app/x 2>/dev/null && echo writable || echo ro')" ro
NOPM='for b in npm npx corepack yarn; do command -v "$b"; done; echo none'
check "app image has no package managers"    "$(C exec -T app sh -c "$NOPM")" none
check "worker image has no package managers" "$(C exec -T worker sh -c "$NOPM")" none
check "tools image has no package managers"  "$(C run --rm --no-deps -T --entrypoint sh migrate -c "$NOPM")" none
check "database port not published"      "$(docker port siteledger-smoke-db-1 | wc -l | tr -d ' ')" 0
LAST=""; for _ in $(seq 1 25); do LAST=$(curl -sk -o /dev/null -w '%{http_code}' -X POST -H "Origin: $B" $B/en/login); done
check "sign-in POSTs rate-limited"       "$LAST" 429
LAST=""; for _ in $(seq 1 25); do LAST=$(curl -sk -o /dev/null -w '%{http_code}' $B/en/login); done
check "page loads not rate-limited"      "$LAST" 200
docker stats --no-stream --format '{{.Name}}\t{{.MemUsage}}' | grep siteledger-smoke || true
exit $FAIL

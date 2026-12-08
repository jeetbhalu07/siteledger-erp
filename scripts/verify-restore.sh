#!/usr/bin/env bash
# Restore test: restores the latest backup into a scratch database, verifies it, records the
# result (RESTORE_TEST) in the live database and drops the scratch database.
#   scripts/verify-restore.sh --identity <age-private-key-file>
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib-env.sh
IDENTITY="${2:?usage: verify-restore.sh --identity <age-private-key-file>}"
URL="${MIGRATION_DATABASE_URL:-$(envval MIGRATION_DATABASE_URL)}"
assert_siteledger_db "$URL"
DIR="${BACKUP_DIR:-$(envval BACKUP_DIR)}"; DIR="${DIR:-./backups}"
LATEST=$(ls -1t "$DIR"/siteledger-*.dump.age 2>/dev/null | head -1)
[[ -n "$LATEST" ]] || { echo "No backups found in $DIR" >&2; exit 1; }
SCRATCH="siteledger_restore_check"
STARTED=$(date -u +%Y-%m-%dT%H:%M:%SZ)
ADMIN_URL=$(with_db "$URL" postgres)
psql "$ADMIN_URL" -q -c "DROP DATABASE IF EXISTS $SCRATCH" >/dev/null
cleanup() { psql "$ADMIN_URL" -q -c "DROP DATABASE IF EXISTS $SCRATCH" >/dev/null || true; }
trap cleanup EXIT

if scripts/restore.sh "$LATEST" --identity "$IDENTITY" --target "$SCRATCH" >/dev/null \
   && OUT=$(npx tsx --conditions=react-server scripts/verify-db.ts "$(with_db "$URL" "$SCRATCH")"); then
  echo "$OUT"
  record_run "$URL" RESTORE_TEST SUCCESS "$STARTED" "{\"backup\":\"$(basename "$LATEST")\"}"
  echo "Restore test passed: $(basename "$LATEST")"
else
  record_run "$URL" RESTORE_TEST FAILED "$STARTED" "{\"backup\":\"$(basename "$LATEST")\"}"
  echo "Restore test FAILED for $(basename "$LATEST")" >&2; exit 1
fi

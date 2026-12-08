#!/usr/bin/env bash
# Encrypted backup of the database and uploaded files.
#   scripts/backup.sh [--keep-days N]
# Output: $BACKUP_DIR/siteledger-<UTC timestamp>.{dump,files.tar}.age  (+ .sha256)
# Encryption: age public-key (recipients file). The private key is NOT needed on this machine.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib-env.sh
need pg_dump; need age; need shasum

KEEP_DAYS=30
[[ "${1:-}" == "--keep-days" ]] && KEEP_DAYS="${2:?}"
URL="${MIGRATION_DATABASE_URL:-$(envval MIGRATION_DATABASE_URL)}"
assert_siteledger_db "$URL"
DIR="${BACKUP_DIR:-$(envval BACKUP_DIR)}"; DIR="${DIR:-./backups}"
RECIPIENTS="${BACKUP_AGE_RECIPIENTS_FILE:-$(envval BACKUP_AGE_RECIPIENTS_FILE)}"
STORAGE="${STORAGE_LOCAL_DIR:-$(envval STORAGE_LOCAL_DIR)}"; STORAGE="${STORAGE:-./storage}"
[[ -s "$RECIPIENTS" ]] || { echo "Backup recipients file not found: $RECIPIENTS (see docs/runbooks/backup-restore.md)" >&2; exit 1; }

umask 077
mkdir -p "$DIR"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
STARTED=$(date -u +%Y-%m-%dT%H:%M:%SZ)
BASE="$DIR/siteledger-$STAMP"
trap 'record_run "$URL" BACKUP FAILED "$STARTED" "{\"error\":\"backup script failed\"}" || true; rm -f "$BASE".*.partial' ERR

# 1. Database: custom-format dump, streamed straight into age (no plaintext on disk).
pg_dump --format=custom --compress=6 "$URL" | age -R "$RECIPIENTS" -o "$BASE.dump.age.partial"
mv "$BASE.dump.age.partial" "$BASE.dump.age"

# 2. Files: already encrypted per file by the app; archived and encrypted again for transport.
if [[ -d "$STORAGE" ]]; then
  tar -C "$STORAGE" -cf - . | age -R "$RECIPIENTS" -o "$BASE.files.tar.age.partial"
  mv "$BASE.files.tar.age.partial" "$BASE.files.tar.age"
fi

( cd "$DIR" && shasum -a 256 "$(basename "$BASE")".*.age > "$(basename "$BASE").sha256" )
DB_SIZE=$(stat -f%z "$BASE.dump.age" 2>/dev/null || stat -c%s "$BASE.dump.age")
DB_SHA=$(shasum -a 256 "$BASE.dump.age" | cut -d' ' -f1)

# 3. Retention (local copies). Off-site retention is configured in production (runbook §1).
find "$DIR" -name 'siteledger-*' -type f -mtime +"$KEEP_DAYS" -delete

record_run "$URL" BACKUP SUCCESS "$STARTED" "{\"file\":\"$(basename "$BASE").dump.age\",\"bytes\":$DB_SIZE,\"sha256\":\"$DB_SHA\"}"
echo "$BASE.dump.age"

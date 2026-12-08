#!/usr/bin/env bash
# Restores an encrypted backup into a NEW, empty database.
#   scripts/restore.sh <backup.dump.age> --identity <age-private-key-file> --target <db_name> [--files <files.tar.age> --storage-dir <dir>]
# Never overwrites an existing database. To replace production, restore under a new name,
# verify it (scripts/verify-restore.sh), then switch DATABASE_URL (runbook §3a).
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib-env.sh
need pg_restore; need age; need psql

BACKUP="${1:?usage: restore.sh <backup.dump.age> --identity <key> --target <db>}"; shift
IDENTITY=""; TARGET=""; FILES=""; STORAGE_DIR=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --identity) IDENTITY="$2"; shift 2 ;;
    --target) TARGET="$2"; shift 2 ;;
    --files) FILES="$2"; shift 2 ;;
    --storage-dir) STORAGE_DIR="$2"; shift 2 ;;
    *) echo "Unknown option $1" >&2; exit 1 ;;
  esac
done
[[ -n "$IDENTITY" && -n "$TARGET" ]] || { echo "--identity and --target are required" >&2; exit 1; }
[[ "$TARGET" =~ ^siteledger_[a-z0-9_]{1,50}$ ]] || { echo "Target must be a new SiteLedger database name: siteledger_<suffix>" >&2; exit 1; }

OWNER_URL="${MIGRATION_DATABASE_URL:-$(envval MIGRATION_DATABASE_URL)}"
assert_siteledger_db "$OWNER_URL"
ADMIN_URL=$(with_db "$OWNER_URL" postgres)
APP_ROLE=$(sed -E 's#^[a-z]+://([^:]+):.*#\1#' <<<"${DATABASE_URL:-$(envval DATABASE_URL)}")
OWNER_ROLE=$(sed -E 's#^[a-z]+://([^:]+):.*#\1#' <<<"$OWNER_URL")

if [[ "$(psql "$ADMIN_URL" -tAc "SELECT 1 FROM pg_database WHERE datname = '$TARGET'")" == "1" ]]; then
  echo "Database $TARGET already exists — refusing to overwrite. Choose a new name." >&2; exit 1
fi
if [[ -f "${BACKUP%.dump.age}.sha256" ]]; then
  ( cd "$(dirname "$BACKUP")" && grep "$(basename "$BACKUP")" "$(basename "${BACKUP%.dump.age}").sha256" | shasum -a 256 -c - >/dev/null ) \
    || { echo "Checksum mismatch for $BACKUP" >&2; exit 1; }
fi

psql "$ADMIN_URL" -q -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$TARGET\" OWNER \"$OWNER_ROLE\" ENCODING 'UTF8' TEMPLATE template0"
TARGET_URL=$(with_db "$OWNER_URL" "$TARGET")
age -d -i "$IDENTITY" "$BACKUP" | pg_restore --exit-on-error --dbname="$TARGET_URL"
psql "$TARGET_URL" -q -v ON_ERROR_STOP=1 <<SQL
ALTER DATABASE "$TARGET" SET timezone TO 'UTC';
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO "$APP_ROLE";
SQL

if [[ -n "$FILES" ]]; then
  [[ -n "$STORAGE_DIR" ]] || { echo "--storage-dir is required with --files" >&2; exit 1; }
  [[ ! -e "$STORAGE_DIR" || -z "$(ls -A "$STORAGE_DIR")" ]] || { echo "$STORAGE_DIR is not empty — refusing to overwrite" >&2; exit 1; }
  mkdir -p "$STORAGE_DIR" && chmod 700 "$STORAGE_DIR"
  age -d -i "$IDENTITY" "$FILES" | tar -C "$STORAGE_DIR" -xf -
fi
echo "Restored into $TARGET"

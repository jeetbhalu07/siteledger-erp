#!/usr/bin/env bash
# Drops and rebuilds the TEST database (siteledger_test) from migrations, then creates the job schema.
# Refuses to run against any other database.
set -euo pipefail
cd "$(dirname "$0")/../.."
envval() { grep -E "^$1=" .env 2>/dev/null | head -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }
: "${TEST_MIGRATION_DATABASE_URL:=$(envval TEST_MIGRATION_DATABASE_URL)}"
: "${TEST_DATABASE_URL:=$(envval TEST_DATABASE_URL)}"
URL="${TEST_MIGRATION_DATABASE_URL:?TEST_MIGRATION_DATABASE_URL is required}"
APP_URL_DB="${TEST_DATABASE_URL:?TEST_DATABASE_URL is required}"
[[ "$URL" =~ /siteledger_test($|\?) ]] || { echo "Refusing: not the test database" >&2; exit 1; }

psql "$URL" -q -v ON_ERROR_STOP=1 <<'SQL'
DROP SCHEMA IF EXISTS pgboss CASCADE;
DROP SCHEMA public CASCADE;
CREATE SCHEMA public;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO siteledger_app;
SQL
MIGRATION_DATABASE_URL="$URL" npx prisma migrate deploy >/dev/null
MIGRATION_DATABASE_URL="$URL" DATABASE_URL="$APP_URL_DB" npx tsx --conditions=react-server scripts/jobs-setup.ts >/dev/null
rm -rf ./storage-test
echo "test database reset"

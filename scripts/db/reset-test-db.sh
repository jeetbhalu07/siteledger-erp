#!/usr/bin/env bash
# Drops and rebuilds the TEST database (siteledger_test) from migrations, then creates the job schema.
# Refuses to run against any other database.
set -euo pipefail
cd "$(dirname "$0")/../.."
source scripts/lib-env.sh
: "${TEST_MIGRATION_DATABASE_URL:=$(envval TEST_MIGRATION_DATABASE_URL)}"
: "${TEST_DATABASE_URL:=$(envval TEST_DATABASE_URL)}"
URL="${TEST_MIGRATION_DATABASE_URL:?TEST_MIGRATION_DATABASE_URL is required}"
APP_URL_DB="${TEST_DATABASE_URL:?TEST_DATABASE_URL is required}"
assert_siteledger_db "$URL" siteledger_test; assert_siteledger_db "$APP_URL_DB" siteledger_test
assert_local_db "$URL"
confirm_destructive "This drops and rebuilds every table in" siteledger_test

# One suite at a time (tests/support/test-db-lock.ts): refuse to reset while a running test suite holds the lock,
# unless this reset was started by that suite itself.
if [[ "${SITELEDGER_TEST_LOCK_HELD:-}" != "1" ]]; then
  holder=$(psql "$URL" -XAtq -c "SELECT a.application_name FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
    WHERE l.locktype = 'advisory' AND l.granted AND l.objid = (hashtextextended('siteledger-test-suite', 0) & 4294967295)::oid LIMIT 1")
  if [[ -n "$holder" ]]; then
    echo "Refusing: siteledger_test is in use by a running test suite ($holder). Run test suites one after another." >&2
    exit 1
  fi
fi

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

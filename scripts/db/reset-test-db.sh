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

# One suite at a time (tests/support/test-db-lock.ts). The advisory lock is HELD for the whole reset, never just
# checked: started on its own, this script re-runs itself under scripts/db/with-test-lock.ts, which takes the lock
# (or refuses if a suite holds it) and keeps it until the reset ends. A test suite that already holds the lock sets
# SITELEDGER_TEST_LOCK_HELD=1 for its children; that claim is verified against the database below.
LOCK_SQL="SELECT count(*) FROM pg_locks l WHERE l.locktype = 'advisory' AND l.granted
  AND l.classid = ((hashtextextended('siteledger-test-suite', 0) >> 32) & 4294967295)::oid
  AND l.objid = (hashtextextended('siteledger-test-suite', 0) & 4294967295)::oid AND l.objsubid = 1"
if [[ "${SITELEDGER_TEST_LOCK_HELD:-}" != "1" ]]; then
  export SITELEDGER_CONFIRM=siteledger_test TEST_MIGRATION_DATABASE_URL="$URL" TEST_DATABASE_URL="$APP_URL_DB"
  exec npx tsx scripts/db/with-test-lock.ts reset "$0"
fi
if [[ "$(psql "$URL" -XAtq -c "$LOCK_SQL")" != "1" ]]; then
  echo "Refusing: SITELEDGER_TEST_LOCK_HELD=1 but no session holds the test-database lock." >&2
  exit 1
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

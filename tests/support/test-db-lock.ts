import { Client } from "pg";

/**
 * One test suite at a time on the shared test database (siteledger_test).
 *
 * The integration and E2E suites both rebuild siteledger_test at start. Two suites running at once corrupt each
 * other (one drops the tables the other is using). Each suite therefore holds a PostgreSQL session-level advisory
 * lock on siteledger_test for its whole run. A second suite fails at once with a clear message instead of resetting
 * the database under the first. The lock lives in the database, so it covers every process on any machine that uses
 * this database, and it is released automatically when the holding process exits or dies (no stale lock files).
 * `scripts/db/reset-test-db.sh` holds the same lock for its whole run (via scripts/db/with-test-lock.ts when started
 * on its own), so another suite cannot start between its check and its reset.
 */
export const TEST_DB_LOCK_NAME = "siteledger-test-suite";
const APP_PREFIX = "siteledger-test-lock";

export async function acquireTestDbLock(suite: string): Promise<() => Promise<void>> {
  const url = process.env.TEST_MIGRATION_DATABASE_URL;
  if (!url || !/\/siteledger_test(\?|$)/u.test(url)) throw new Error("TEST_MIGRATION_DATABASE_URL must point at siteledger_test");
  const client = new Client({ connectionString: url, application_name: `${APP_PREFIX}:${suite}:${process.pid}` });
  await client.connect();
  const got = await client.query<{ ok: boolean }>("SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS ok", [TEST_DB_LOCK_NAME]);
  if (!got.rows[0]?.ok) {
    const holder = await client.query<{ application_name: string; backend_start: Date }>(
      `SELECT a.application_name, a.backend_start FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
       WHERE l.locktype = 'advisory' AND l.granted AND l.objsubid = 1
         AND l.classid = ((hashtextextended($1, 0) >> 32) & 4294967295)::oid
         AND l.objid = (hashtextextended($1, 0) & 4294967295)::oid LIMIT 1`,
      [TEST_DB_LOCK_NAME],
    );
    await client.end();
    const who = holder.rows[0] ? `${holder.rows[0].application_name} (since ${holder.rows[0].backend_start.toISOString()})` : "another session";
    throw new Error(
      `siteledger_test is in use by ${who}. Test suites that reset the test database must run one after another: ` +
        "wait for it to finish (or stop it), then run this suite again.",
    );
  }
  // Child processes (the reset script) may reset while this suite holds the lock.
  process.env.SITELEDGER_TEST_LOCK_HELD = "1";
  return async () => {
    await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [TEST_DB_LOCK_NAME]).catch(() => undefined);
    await client.end().catch(() => undefined);
  };
}

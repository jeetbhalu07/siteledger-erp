/**
 * Ledger reconciliation invariants across every organization (read-only; owner connection, so RLS does not hide rows).
 *   npm run verify:ledger [-- owner-connection-url]
 * The checks live in src/modules/ledger/invariants.ts (also run by the integration tests). Exits non-zero on any
 * failure. Read-only: it never writes.
 */
import "dotenv/config";
import pg from "pg";
import { assertSiteLedgerDatabaseUrl } from "../src/config/database-guard";
import { ledgerInvariants } from "../src/modules/ledger/invariants";

async function main() {
  const url = process.argv[2] ?? process.env.MIGRATION_DATABASE_URL;
  if (!url) throw new Error("owner connection URL required");
  assertSiteLedgerDatabaseUrl(url);
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    await c.query("BEGIN READ ONLY");
    const checks = await ledgerInvariants((sql) => c.query(sql));
    const totals = (await c.query("SELECT count(DISTINCT organization_id) AS o, count(*) AS e FROM journal_entry")).rows[0] as { o: string; e: string };
    const counts = (await c.query("SELECT count(*) AS n FROM cash_day_close")).rows[0] as { n: string };
    await c.query("ROLLBACK");
    for (const ch of checks) console.log(`${ch.ok ? "PASS" : "FAIL"}  ${ch.name}${ch.detail ? ` (${ch.detail})` : ""}`);
    console.log(`checked: organizations=${totals.o} entries=${totals.e} cash counts=${counts.n}`);
    if (checks.some((ch) => !ch.ok)) process.exitCode = 1;
  } finally {
    await c.end();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

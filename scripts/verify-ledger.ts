/**
 * Ledger reconciliation invariants across every organization (read-only; owner connection, so RLS does not hide rows).
 *   npm run verify:ledger [-- owner-connection-url]
 * Checks, all computed in SQL with NUMERIC (no floating point):
 *   1. every journal entry balances (sum of debits = sum of credits) and matches its stored total and line count;
 *   2. every line is one-sided and non-negative;
 *   3. per organization and book, total debits = total credits (trial balance);
 *   4. a reversal mirrors its original exactly (each account's debit/credit swapped), and nothing is reversed twice;
 *   5. vouchers and entries agree: recorded vouchers have an entry; drafts, pending, approved and cancelled ones have none;
 *   6. voucher numbers are unique per organization and type.
 * Exits non-zero on any failure. Read-only: it never writes.
 */
import "dotenv/config";
import pg from "pg";
import { assertSiteLedgerDatabaseUrl } from "../src/config/database-guard";

async function main() {
  const url = process.argv[2] ?? process.env.MIGRATION_DATABASE_URL;
  if (!url) throw new Error("owner connection URL required");
  assertSiteLedgerDatabaseUrl(url);
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  const checks: { name: string; ok: boolean; detail?: string }[] = [];
  const count = async (name: string, sql: string) => {
    const n = Number((await c.query(sql)).rows[0]?.n ?? 0);
    checks.push({ name, ok: n === 0, detail: n ? `${n} problem(s)` : undefined });
  };
  try {
    await c.query("BEGIN READ ONLY");
    await count("entries balance and match stored totals", `
      SELECT count(*) AS n FROM (
        SELECT e.id FROM journal_entry e JOIN journal_line l ON l.entry_id = e.id
        GROUP BY e.id, e.total_amount, e.line_count
        HAVING sum(l.debit) <> sum(l.credit) OR sum(l.debit) <> e.total_amount OR count(*) <> e.line_count
      ) x`);
    await count("entries without lines", `SELECT count(*) AS n FROM journal_entry e WHERE NOT EXISTS (SELECT 1 FROM journal_line l WHERE l.entry_id = e.id)`);
    await count("lines are one-sided and non-negative", `
      SELECT count(*) AS n FROM journal_line WHERE debit < 0 OR credit < 0 OR (debit > 0 AND credit > 0) OR (debit = 0 AND credit = 0)`);
    await count("trial balance per organization and book", `
      SELECT count(*) AS n FROM (
        SELECT e.organization_id, e.book_id FROM journal_entry e JOIN journal_line l ON l.entry_id = e.id
        GROUP BY e.organization_id, e.book_id HAVING sum(l.debit) <> sum(l.credit)
      ) x`);
    await count("reversals mirror their originals", `
      WITH r AS (SELECT id, reversal_of_id FROM journal_entry WHERE reversal_of_id IS NOT NULL),
      orig AS (SELECT r.id AS rid, l.account_id, sum(l.debit) AS d, sum(l.credit) AS cr FROM r JOIN journal_line l ON l.entry_id = r.reversal_of_id GROUP BY r.id, l.account_id),
      rev AS (SELECT r.id AS rid, l.account_id, sum(l.debit) AS d, sum(l.credit) AS cr FROM r JOIN journal_line l ON l.entry_id = r.id GROUP BY r.id, l.account_id)
      SELECT count(*) AS n FROM orig FULL JOIN rev ON orig.rid = rev.rid AND orig.account_id = rev.account_id
      WHERE orig.rid IS NULL OR rev.rid IS NULL OR orig.d <> rev.cr OR orig.cr <> rev.d`);
    await count("reversed entries have exactly one reversal", `
      SELECT count(*) AS n FROM journal_entry e WHERE e.status = 'REVERSED'
        AND (SELECT count(*) FROM journal_entry r WHERE r.reversal_of_id = e.id) <> 1`);
    await count("recorded vouchers have an entry; others have none", `
      SELECT count(*) AS n FROM voucher WHERE
        (status IN ('POSTED', 'REVERSED') AND journal_entry_id IS NULL) OR
        (status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'CANCELLED') AND journal_entry_id IS NOT NULL) OR
        (status = 'REVERSED' AND reversal_entry_id IS NULL)`);
    await count("voucher numbers unique per organization and type", `
      SELECT count(*) AS n FROM (SELECT 1 FROM journal_entry GROUP BY organization_id, voucher_type, voucher_number HAVING count(*) > 1) x`);
    const totals = (await c.query("SELECT count(DISTINCT organization_id) AS o, count(*) AS e FROM journal_entry")).rows[0] as { o: string; e: string };
    await c.query("ROLLBACK");
    for (const ch of checks) console.log(`${ch.ok ? "PASS" : "FAIL"}  ${ch.name}${ch.detail ? ` (${ch.detail})` : ""}`);
    console.log(`checked: organizations=${totals.o} entries=${totals.e}`);
    if (checks.some((ch) => !ch.ok)) process.exitCode = 1;
  } finally {
    await c.end();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

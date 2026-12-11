/**
 * Ledger reconciliation invariants across every organization, computed in SQL with NUMERIC (no floating point).
 * Run by `npm run verify:ledger` (CI runs it after the integration tests) on an owner connection, so RLS hides
 * nothing. The caller owns the transaction (the script uses BEGIN READ ONLY). Read-only: nothing here writes.
 *   1. every journal entry balances and matches its stored total and line count; no entry without lines;
 *   2. every line is one-sided and non-negative;
 *   3. per organization and book, total debits = total credits (trial balance);
 *   4. a reversal mirrors its original exactly, and nothing is reversed twice;
 *   5. vouchers and entries agree: recorded vouchers have an entry; drafts, pending, approved and cancelled none;
 *   6. voucher numbers are unique per organization and type;
 *   7. moves between own accounts (transfers and their reversals) touch only cash and bank accounts, so they are
 *      never income or spending and cancel out in the Daily Rojmel's combined figures (ADR-0040);
 *   8. a day-end cash count whose ledger figures are still current states exactly the ledger's cash at that day
 *      (expected = debits − credits of the business book up to that date), and its difference is counted − expected;
 *   9. N9: cash counts never post — the database guard triggers (both orders) are present and enabled, the app role
 *      cannot write their marks (guard_tx), and no entry claims a count as its source.
 */
export type Query = (sql: string) => Promise<{ rows: Record<string, unknown>[] }>;
export type InvariantResult = { name: string; ok: boolean; detail?: string };

/** Day-end counts compared with the ledger by invariant 8 (those whose figures are still current). */
export const CURRENT_COUNTS_SQL = `
  WITH pos AS (
    SELECT c.id, c.expected_amount, c.counted_amount, c.difference, c.ledger_fingerprint,
      count(l.id) AS n,
      coalesce(sum(l.debit), 0)::numeric(18,2) AS dr,
      coalesce(sum(l.credit), 0)::numeric(18,2) AS cr
    FROM cash_day_close c
    LEFT JOIN journal_line l ON l.account_id = c.account_id AND l.organization_id = c.organization_id
      AND EXISTS (SELECT 1 FROM journal_entry e JOIN book b ON b.id = e.book_id
                  WHERE e.id = l.entry_id AND e.entry_date <= c.close_date AND b.kind = 'BUSINESS')
    WHERE c.status <> 'REOPENED'
    GROUP BY c.id
  )
  SELECT * FROM pos WHERE ledger_fingerprint = n::text || '|' || dr::text || '|' || cr::text`;

export async function ledgerInvariants(query: Query): Promise<InvariantResult[]> {
  const checks: InvariantResult[] = [];
  const count = async (name: string, sql: string) => {
    const n = Number((await query(sql)).rows[0]?.n ?? 0);
    checks.push({ name, ok: n === 0, detail: n ? `${n} problem(s)` : undefined });
  };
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
  await count("moves between own accounts touch only cash and bank", `
    SELECT count(*) AS n FROM journal_line l JOIN journal_entry e ON e.id = l.entry_id JOIN account a ON a.id = l.account_id
    WHERE e.intent = 'TRANSFER' AND a.group_key NOT IN ('cash', 'bank')`);
  await count("current cash counts state the ledger's cash exactly", `
    SELECT count(*) AS n FROM (${CURRENT_COUNTS_SQL}) x
    WHERE expected_amount <> dr - cr OR difference <> counted_amount - expected_amount`);
  await count("cash counts never post (N9 guard in place, no entry from a count)", `
    SELECT (5 - (SELECT count(*) FROM pg_trigger WHERE tgenabled = 'O' AND tgname IN
        ('cash_day_close_mark_tx', 'cash_day_close_no_posting', 'journal_entry_no_cash_count', 'journal_line_no_cash_count', 'voucher_no_cash_count')))
      + (SELECT count(*) FROM pg_roles r WHERE r.rolname = 'siteledger_app'
          AND (has_table_privilege(r.oid, 'guard_tx', 'INSERT') OR has_table_privilege(r.oid, 'guard_tx', 'UPDATE') OR has_table_privilege(r.oid, 'guard_tx', 'DELETE')))
      + (SELECT count(*) FROM journal_entry WHERE source_type = 'cash_day_close') AS n`);
  return checks;
}

import "server-only";
import type { Tx } from "@/server/db";
import { Prisma } from "@/generated/prisma/client";
import { money, moneyString } from "@/lib/money";
import { rojmelDay } from "./rojmel";

/**
 * Metric registry — ledger metrics (doc 08 §8). The ONLY place that turns posted journal lines into money figures.
 * Every function reads POSTED and REVERSED entries (a reversal is its own posted entry, so both count) of the
 * BUSINESS book only: personal books never reach business reports (doc 08 §4 rule 10).
 * Amounts are returned as decimal strings.
 */

const D = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
const s = (v: Prisma.Decimal | string | null | undefined) => moneyString(v == null ? "0" : v.toString());

export type TrialBalanceRow = {
  accountId: string; code: string; name: string; nameGu: string | null; accountClass: string; groupKey: string;
  debit: string; credit: string; balance: string; side: "DR" | "CR" | "NIL";
};

/** Trial balance as of a date: cumulative totals of every account with postings. */
export async function trialBalance(tx: Tx, orgId: string, opts: { asOf: string }) {
  const sums = await tx.journalLine.groupBy({
    by: ["accountId"],
    where: { organizationId: orgId, entry: { entryDate: { lte: D(opts.asOf) }, book: { kind: "BUSINESS" } } },
    _sum: { debit: true, credit: true },
  });
  const accounts = await tx.account.findMany({ where: { organizationId: orgId, id: { in: sums.map((r) => r.accountId) } } });
  const byId = new Map(accounts.map((a) => [a.id, a]));
  let totalDr = money("0");
  let totalCr = money("0");
  const rows = sums.map((r): TrialBalanceRow => {
    const a = byId.get(r.accountId)!;
    const dr = money(s(r._sum.debit));
    const cr = money(s(r._sum.credit));
    const bal = dr.minus(cr);
    if (bal.isPositive() && !bal.isZero()) totalDr = totalDr.plus(bal);
    if (bal.isNegative()) totalCr = totalCr.plus(bal.abs());
    return {
      accountId: a.id, code: a.code, name: a.name, nameGu: a.nameGu, accountClass: a.accountClass, groupKey: a.groupKey,
      debit: moneyString(dr), credit: moneyString(cr), balance: moneyString(bal.abs()),
      side: bal.isZero() ? "NIL" : bal.isPositive() ? "DR" : "CR",
    };
  }).sort((x, y) => x.code.localeCompare(y.code));
  return { asOf: opts.asOf, rows, totalDebit: moneyString(totalDr), totalCredit: moneyString(totalCr), balanced: totalDr.equals(totalCr) };
}

/** Signed balance (debit − credit) of one account before a date (exclusive) or up to a date (inclusive). */
async function balanceOf(tx: Tx, orgId: string, accountId: string, where: Prisma.DateTimeFilter) {
  const r = await tx.journalLine.aggregate({
    where: { organizationId: orgId, accountId, entry: { entryDate: where, book: { kind: "BUSINESS" } } },
    _sum: { debit: true, credit: true },
  });
  return money(s(r._sum.debit)).minus(money(s(r._sum.credit)));
}

export type StatementLine = {
  entryId: string; entryDate: string; voucherNumber: string; voucherType: string; intent: string; narration: string | null;
  status: string; debit: string; credit: string; running: string;
};

/** Account statement (ledger) with opening balance, lines and running balance (debit − credit). */
export async function accountStatement(tx: Tx, orgId: string, accountId: string, opts: { from: string; to: string }) {
  const opening = await balanceOf(tx, orgId, accountId, { lt: D(opts.from) });
  const lines = await tx.journalLine.findMany({
    where: { organizationId: orgId, accountId, entry: { entryDate: { gte: D(opts.from), lte: D(opts.to) }, book: { kind: "BUSINESS" } } },
    include: { entry: true },
    orderBy: [{ entry: { entryDate: "asc" } }, { entry: { postedAt: "asc" } }, { lineNo: "asc" }],
  });
  let run = opening;
  let totalDr = money("0");
  let totalCr = money("0");
  const out: StatementLine[] = lines.map((l) => {
    const dr = money(s(l.debit));
    const cr = money(s(l.credit));
    run = run.plus(dr).minus(cr);
    totalDr = totalDr.plus(dr);
    totalCr = totalCr.plus(cr);
    return {
      entryId: l.entryId, entryDate: l.entry.entryDate.toISOString().slice(0, 10), voucherNumber: l.entry.voucherNumber,
      voucherType: l.entry.voucherType, intent: l.entry.intent, narration: l.narration ?? l.entry.narration, status: l.entry.status,
      debit: moneyString(dr), credit: moneyString(cr), running: moneyString(run),
    };
  });
  return { opening: moneyString(opening), lines: out, totalDebit: moneyString(totalDr), totalCredit: moneyString(totalCr), closing: moneyString(run) };
}

/** Current balance of every cash and bank account (as of a date). */
export async function moneyAccountBalances(tx: Tx, orgId: string, opts: { asOf: string }) {
  const accounts = await tx.account.findMany({
    where: { organizationId: orgId, groupKey: { in: ["cash", "bank"] }, isGroup: false, book: { kind: "BUSINESS" } },
    orderBy: { code: "asc" }, include: { bank: true },
  });
  const sums = await tx.journalLine.groupBy({
    by: ["accountId"],
    where: { organizationId: orgId, accountId: { in: accounts.map((a) => a.id) }, entry: { entryDate: { lte: D(opts.asOf) } } },
    _sum: { debit: true, credit: true },
  });
  const byId = new Map(sums.map((r) => [r.accountId, money(s(r._sum.debit)).minus(money(s(r._sum.credit)))]));
  let cash = money("0");
  let bank = money("0");
  const rows = accounts.map((a) => {
    const bal = byId.get(a.id) ?? money("0");
    if (a.groupKey === "cash") cash = cash.plus(bal); else bank = bank.plus(bal);
    return { accountId: a.id, code: a.code, name: a.name, nameGu: a.nameGu, groupKey: a.groupKey, status: a.status,
      bankName: a.bank?.bankName ?? null, accountLast4: a.bank?.accountLast4 ?? null, balance: moneyString(bal) };
  });
  return { rows, totalCash: moneyString(cash), totalBank: moneyString(bank), total: moneyString(cash.plus(bank)) };
}

/** Journal register: posted entries with their lines in a date range. */
export async function journalRegister(tx: Tx, orgId: string, opts: { from: string; to: string; voucherType?: string; status?: "POSTED" | "REVERSED"; take?: number }) {
  const entries = await tx.journalEntry.findMany({
    where: {
      organizationId: orgId, entryDate: { gte: D(opts.from), lte: D(opts.to) }, book: { kind: "BUSINESS" },
      ...(opts.voucherType ? { voucherType: opts.voucherType as never } : {}), ...(opts.status ? { status: opts.status } : {}),
    },
    include: { lines: { include: { account: { select: { code: true, name: true, nameGu: true } } }, orderBy: { lineNo: "asc" } } },
    orderBy: [{ entryDate: "asc" }, { postedAt: "asc" }],
    take: opts.take ?? 500,
  });
  return entries.map((e) => ({
    id: e.id, entryDate: e.entryDate.toISOString().slice(0, 10), voucherNumber: e.voucherNumber, voucherType: e.voucherType, intent: e.intent,
    narration: e.narration, status: e.status, total: s(e.totalAmount), reversalOfId: e.reversalOfId,
    lines: e.lines.map((l) => ({ code: l.account.code, name: l.account.name, nameGu: l.account.nameGu, debit: s(l.debit), credit: s(l.credit) })),
  }));
}

/** Totals of the money accounts' movements for a period (cash book / bank book summary). */
export async function moneyBook(tx: Tx, orgId: string, group: "cash" | "bank", opts: { from: string; to: string }) {
  const accounts = await tx.account.findMany({ where: { organizationId: orgId, groupKey: group, isGroup: false, book: { kind: "BUSINESS" } }, orderBy: { code: "asc" } });
  const books = [];
  for (const a of accounts) books.push({ account: { id: a.id, code: a.code, name: a.name, nameGu: a.nameGu }, ...(await accountStatement(tx, orgId, a.id, opts)) });
  return books;
}

/** Financial years and periods with entry counts. */
export async function periodStatus(tx: Tx, orgId: string) {
  const years = await tx.fiscalYear.findMany({ where: { organizationId: orgId }, include: { periods: { orderBy: { periodNo: "asc" } } }, orderBy: { startDate: "desc" } });
  const counts = await tx.journalEntry.groupBy({ by: ["periodId"], where: { organizationId: orgId }, _count: { _all: true } });
  const byPeriod = new Map(counts.map((c) => [c.periodId, c._count._all]));
  return years.map((y) => ({
    id: y.id, label: y.label, status: y.status, start: y.startDate.toISOString().slice(0, 10), end: y.endDate.toISOString().slice(0, 10),
    periods: y.periods.map((p) => ({ id: p.id, periodNo: p.periodNo, start: p.startDate.toISOString().slice(0, 10), end: p.endDate.toISOString().slice(0, 10), status: p.status, entries: byPeriod.get(p.id) ?? 0, lockedAt: p.lockedAt })),
  }));
}

/** Opening-balance verification: the posted OPENING entry and whether it balances. */
export async function openingVerification(tx: Tx, orgId: string) {
  const e = await tx.journalEntry.findFirst({
    where: { organizationId: orgId, voucherType: "OPENING", status: "POSTED", book: { kind: "BUSINESS" } },
    include: { lines: { include: { account: true } } },
  });
  if (!e) return null;
  let dr = money("0");
  let cr = money("0");
  const byClass: Record<string, { debit: string; credit: string }> = {};
  for (const l of e.lines) {
    dr = dr.plus(money(s(l.debit)));
    cr = cr.plus(money(s(l.credit)));
    const c = (byClass[l.account.accountClass] ??= { debit: "0.00", credit: "0.00" });
    c.debit = moneyString(money(c.debit).plus(money(s(l.debit))));
    c.credit = moneyString(money(c.credit).plus(money(s(l.credit))));
  }
  return { entryId: e.id, voucherNumber: e.voucherNumber, entryDate: e.entryDate.toISOString().slice(0, 10), lines: e.lines.length, totalDebit: moneyString(dr), totalCredit: moneyString(cr), balanced: dr.equals(cr), byClass };
}

/** General ledger: the statement of every account that has postings up to `to` (opening, lines, closing). */
export async function generalLedger(tx: Tx, orgId: string, opts: { from: string; to: string; maxAccounts?: number }) {
  const used = await tx.journalLine.groupBy({
    by: ["accountId"],
    where: { organizationId: orgId, entry: { entryDate: { lte: D(opts.to) }, book: { kind: "BUSINESS" } } },
  });
  const accounts = await tx.account.findMany({ where: { organizationId: orgId, id: { in: used.map((u) => u.accountId) } }, orderBy: { code: "asc" }, take: opts.maxAccounts ?? 300 });
  const out = [];
  for (const a of accounts) {
    const st = await accountStatement(tx, orgId, a.id, opts);
    out.push({ account: { id: a.id, code: a.code, name: a.name, nameGu: a.nameGu, accountClass: a.accountClass }, ...st });
  }
  return { accounts: out, truncated: used.length > accounts.length };
}

export type ReconciliationCheck = { key: string; ok: boolean; expected: string; actual: string };

/**
 * Reconciliation of the reports against the ledger as of a date (shown on the reports page and run by
 * `npm run verify:ledger`): every entry balances; the trial balance balances; cash and bank totals equal the trial
 * balance rows of those accounts; the Daily Rojmel's closing cash and bank equal those balances and its movements add
 * up (opening + received − paid ± own-account moves = closing); cash counts never reach the books (N9: the database
 * guard triggers are present and no entry claims a count as its source). `npm run verify:ledger` runs the SQL
 * invariants in `src/modules/ledger/invariants.ts` (including the transfer, cash-count and N9 checks), not these.
 * Business book only.
 */
export async function reconciliationChecks(tx: Tx, orgId: string, opts: { asOf: string }): Promise<ReconciliationCheck[]> {
  const unbalanced = await tx.$queryRaw<{ n: bigint }[]>`
    SELECT count(*)::bigint AS n FROM (
      SELECT je.id FROM journal_entry je JOIN journal_line jl ON jl.entry_id = je.id
      JOIN book b ON b.id = je.book_id AND b.kind = 'BUSINESS'
      WHERE je.organization_id = ${orgId}::uuid AND je.entry_date <= ${D(opts.asOf)}::date
      GROUP BY je.id HAVING sum(jl.debit) <> sum(jl.credit)) x`;
  const tb = await trialBalance(tx, orgId, opts);
  const cashBank = await moneyAccountBalances(tx, orgId, opts);
  const tbMoney = tb.rows.filter((r) => r.groupKey === "cash" || r.groupKey === "bank")
    .reduce((acc, r) => acc.plus(r.side === "CR" ? money(r.balance).negated() : money(r.balance)), money("0"));
  const totals = await tx.journalLine.aggregate({ where: { organizationId: orgId, entry: { entryDate: { lte: D(opts.asOf) }, book: { kind: "BUSINESS" } } }, _sum: { debit: true, credit: true } });
  const day = await rojmelDay(tx, orgId, { date: opts.asOf, scope: "all", pendingWhere: {}, showParty: false });
  const rojmelTotal = moneyString(money(day.cash.closing).plus(money(day.bank.closing)));
  const fromCounts = await tx.journalEntry.count({ where: { organizationId: orgId, sourceType: "cash_day_close" } });
  // N9 is enforced by database triggers (migrations 20261213130000 and 20261213140000); a missing or disabled guard is a failure too.
  const guards = await tx.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM pg_trigger WHERE tgenabled = 'O' AND tgname IN
    ('cash_day_close_mark_tx', 'cash_day_close_no_posting', 'journal_entry_no_cash_count', 'journal_line_no_cash_count', 'voucher_no_cash_count')`;
  const missingGuards = 5 - Number(guards[0]?.n ?? 0);
  return [
    { key: "entries_balanced", ok: unbalanced[0]!.n === 0n, expected: "0", actual: unbalanced[0]!.n.toString() },
    { key: "trial_balance_balanced", ok: tb.balanced, expected: tb.totalDebit, actual: tb.totalCredit },
    { key: "line_totals_equal", ok: s(totals._sum.debit) === s(totals._sum.credit), expected: s(totals._sum.debit), actual: s(totals._sum.credit) },
    { key: "cash_bank_match", ok: moneyString(tbMoney) === cashBank.total, expected: moneyString(tbMoney), actual: cashBank.total },
    { key: "rojmel_matches_books", ok: rojmelTotal === cashBank.total && day.cash.consistent && day.bank.consistent, expected: cashBank.total, actual: rojmelTotal },
    { key: "cash_counts_never_post", ok: fromCounts === 0 && missingGuards === 0, expected: "0", actual: String(fromCounts + missingGuards) },
  ];
}

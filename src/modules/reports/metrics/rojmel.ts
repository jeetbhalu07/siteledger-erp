import "server-only";
import type { Tx } from "@/server/db";
import { Prisma } from "@/generated/prisma/client";
import { money, moneyString, type Money } from "@/lib/money";

/**
 * Metric registry — Daily Rojmel, cash counts and supervisor cash (P2-M8/P2-M9, ADR-0037/0040).
 * The Rojmel is a view of the posted ledger (business book only): there is no second set of books. Drafts, entries
 * waiting for approval and approved-but-not-recorded entries are listed apart and never reach a total.
 * - Money coming in is not income and money going out is not an expense: only expense lines count as spending.
 * - Transfers between the business's own money accounts are listed apart; in a combined view they cancel out.
 * Amounts are decimal strings.
 */

const D = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const s = (v: Prisma.Decimal | string | null | undefined) => moneyString(v == null ? "0" : v.toString());
const ZERO = () => money("0");
const BOOK = { book: { kind: "BUSINESS" as const } };

/** Accounts visible to the caller: "all" (every cash/bank account) or a list of account ids. */
export type MoneyScope = "all" | string[];

const holder = { select: { id: true, user: { select: { name: true } } } } as const;

async function moneyAccounts(tx: Tx, orgId: string, scope: MoneyScope, accountId?: string | null) {
  return tx.account.findMany({
    where: {
      organizationId: orgId, groupKey: { in: ["cash", "bank"] }, isGroup: false, ...BOOK,
      id: { in: accountId ? (scope === "all" || scope.includes(accountId) ? [accountId] : []) : scope === "all" ? undefined : scope },
    },
    orderBy: { code: "asc" },
    include: { custodian: holder },
  });
}

/**
 * Position of one cash account at the end of a day: the expected (book) balance and a fingerprint of everything
 * recorded on it up to that day. Any later entry, back-dated entry or reversal up to that day changes the fingerprint,
 * which is how a cash count notices that the figures it was compared with have changed.
 */
export async function cashPosition(tx: Tx, orgId: string, accountId: string, date: string) {
  const r = await tx.journalLine.aggregate({
    where: { organizationId: orgId, accountId, entry: { entryDate: { lte: D(date) }, ...BOOK } },
    _sum: { debit: true, credit: true }, _count: { _all: true },
  });
  const dr = s(r._sum.debit);
  const cr = s(r._sum.credit);
  return { expected: moneyString(money(dr).minus(money(cr))), fingerprint: `${r._count._all}|${dr}|${cr}` };
}

type Flow = { received: Money; paid: Money; transferIn: Money; transferOut: Money };
const flow = (): Flow => ({ received: ZERO(), paid: ZERO(), transferIn: ZERO(), transferOut: ZERO() });
const flowOut = (f: Flow) => ({ received: moneyString(f.received), paid: moneyString(f.paid), transferIn: moneyString(f.transferIn), transferOut: moneyString(f.transferOut) });

export type RojmelRow = {
  entryId: string; voucherId: string | null; number: string; intent: string; transfer: boolean; correction: boolean;
  narration: string | null; category: { name: string; nameGu: string | null } | null; party: { name: string; nameGu: string | null } | null;
  sites: string[]; cash: string; bank: string; spending: string; documents: number;
  moves: { accountId: string; name: string; nameGu: string | null; kind: "cash" | "bank"; amountIn: string; amountOut: string }[];
};

/**
 * The Rojmel for one day: each visible cash/bank account with opening, money in, money out and closing; the day's
 * recorded entries that moved that money; transfers; spending by category; and the entries not yet recorded.
 * `siteId` narrows the entries to one site (opening and closing stay per account: cash is not kept per site).
 */
export async function rojmelDay(tx: Tx, orgId: string, opts: {
  date: string; scope: MoneyScope; accountId?: string | null; siteId?: string | null;
  /** Filter for the not-yet-recorded entries the caller may see (voucher scope). */
  pendingWhere: Prisma.VoucherWhereInput; showParty: boolean;
}) {
  const accounts = await moneyAccounts(tx, orgId, opts.scope, opts.accountId);
  const ids = accounts.map((a) => a.id);
  const day = D(opts.date);
  const [before, during, upto] = await Promise.all([
    tx.journalLine.groupBy({ by: ["accountId"], where: { organizationId: orgId, accountId: { in: ids }, entry: { entryDate: { lt: day }, ...BOOK } }, _sum: { debit: true, credit: true } }),
    tx.journalLine.groupBy({ by: ["accountId"], where: { organizationId: orgId, accountId: { in: ids }, entry: { entryDate: day, ...BOOK } }, _sum: { debit: true, credit: true } }),
    tx.journalLine.groupBy({ by: ["accountId"], where: { organizationId: orgId, accountId: { in: ids }, entry: { entryDate: { lte: day }, ...BOOK } }, _sum: { debit: true, credit: true }, _count: { _all: true } }),
  ]);
  const net = (rows: typeof before) => new Map(rows.map((r) => [r.accountId, money(s(r._sum.debit)).minus(money(s(r._sum.credit)))]));
  const openingBy = net(before);
  const dayBy = new Map(during.map((r) => [r.accountId, { in: money(s(r._sum.debit)), out: money(s(r._sum.credit)) }]));
  const printBy = new Map(upto.map((r) => [r.accountId, `${r._count._all}|${s(r._sum.debit)}|${s(r._sum.credit)}`]));
  const kindOf = new Map(accounts.map((a) => [a.id, a.groupKey as "cash" | "bank"]));

  const siteFilter: Prisma.JournalEntryWhereInput = opts.siteId
    ? { OR: [{ lines: { some: { siteId: opts.siteId } } }, { voucher: { siteId: opts.siteId } }, { voucherReversal: { siteId: opts.siteId } }] }
    : {};
  const voucherInfo = { select: { id: true, category: { select: { name: true, nameGu: true } }, party: { select: { name: true, nameGu: true } }, site: { select: { code: true } } } } as const;
  const entries = await tx.journalEntry.findMany({
    where: { organizationId: orgId, entryDate: day, ...BOOK, lines: { some: { accountId: { in: ids } } }, ...siteFilter },
    include: {
      lines: { include: { account: { select: { id: true, name: true, nameGu: true, groupKey: true, accountClass: true } }, site: { select: { code: true } } }, orderBy: { lineNo: "asc" } },
      voucher: voucherInfo, voucherReversal: voucherInfo,
    },
    orderBy: [{ postedAt: "asc" }, { voucherNumber: "asc" }],
  });
  const voucherIds = entries.map((e) => (e.voucher ?? e.voucherReversal)?.id).filter((x): x is string => !!x);
  const docs = voucherIds.length
    ? await tx.attachment.groupBy({ by: ["ownerId"], where: { organizationId: orgId, ownerType: "voucher", ownerId: { in: voucherIds }, deletedAt: null }, _count: { _all: true } })
    : [];
  const docsBy = new Map(docs.map((d) => [d.ownerId, d._count._all]));

  const totals = { cash: flow(), bank: flow() };
  const spendBy = new Map<string, { name: string; nameGu: string | null; categorised: boolean; amount: Money }>();
  let spendTotal = ZERO();
  const rows: RojmelRow[] = entries.map((e) => {
    const v = e.voucher ?? e.voucherReversal;
    const transfer = e.intent === "TRANSFER";
    const nets = { cash: ZERO(), bank: ZERO() };
    const moves: RojmelRow["moves"] = [];
    let spending = ZERO();
    for (const l of e.lines) {
      const dr = money(s(l.debit));
      const cr = money(s(l.credit));
      const k = kindOf.get(l.accountId);
      if (k) {
        nets[k] = nets[k].plus(dr).minus(cr);
        moves.push({ accountId: l.accountId, name: l.account.name, nameGu: l.account.nameGu, kind: k, amountIn: moneyString(dr), amountOut: moneyString(cr) });
      }
      if (l.account.accountClass === "EXPENSE") {
        const amt = dr.minus(cr);
        spending = spending.plus(amt);
        const key = v?.category ? `c:${v.category.name}` : `a:${l.accountId}`;
        const cur = spendBy.get(key) ?? { name: v?.category?.name ?? l.account.name, nameGu: v?.category?.nameGu ?? l.account.nameGu, categorised: !!v?.category, amount: ZERO() };
        cur.amount = cur.amount.plus(amt);
        spendBy.set(key, cur);
      }
    }
    spendTotal = spendTotal.plus(spending);
    for (const k of ["cash", "bank"] as const) {
      const n = nets[k];
      if (n.isZero()) continue;
      const f = totals[k];
      if (transfer) { if (n.isPositive()) f.transferIn = f.transferIn.plus(n); else f.transferOut = f.transferOut.plus(n.abs()); }
      else if (n.isPositive()) f.received = f.received.plus(n);
      else f.paid = f.paid.plus(n.abs());
    }
    const sites = [...new Set([v?.site?.code, ...e.lines.map((l) => l.site?.code)].filter((x): x is string => !!x))];
    return {
      entryId: e.id, voucherId: v?.id ?? null, number: e.voucherNumber, intent: e.intent, transfer, correction: e.voucherType === "REVERSAL",
      narration: e.narration, category: v?.category ?? null, party: opts.showParty ? (v?.party ?? null) : null, sites,
      cash: moneyString(nets.cash), bank: moneyString(nets.bank), spending: moneyString(spending), documents: v ? (docsBy.get(v.id) ?? 0) : 0, moves,
    };
  });

  const liveCloses = await tx.cashDayClose.findMany({
    where: { organizationId: orgId, accountId: { in: ids.filter((id) => kindOf.get(id) === "cash") }, closeDate: day, status: { not: "REOPENED" } },
  });
  const closeBy = new Map(liveCloses.map((c) => [c.accountId, c]));

  const groupTotals = { cash: { opening: ZERO(), closing: ZERO() }, bank: { opening: ZERO(), closing: ZERO() } };
  const accountRows = accounts.map((a) => {
    const k = a.groupKey as "cash" | "bank";
    const opening = openingBy.get(a.id) ?? ZERO();
    const mv = dayBy.get(a.id) ?? { in: ZERO(), out: ZERO() };
    const closing = opening.plus(mv.in).minus(mv.out);
    groupTotals[k].opening = groupTotals[k].opening.plus(opening);
    groupTotals[k].closing = groupTotals[k].closing.plus(closing);
    const c = closeBy.get(a.id);
    return {
      accountId: a.id, code: a.code, name: a.name, nameGu: a.nameGu, kind: k, status: a.status, holder: a.custodian?.user.name ?? null,
      opening: moneyString(opening), amountIn: moneyString(mv.in), amountOut: moneyString(mv.out), closing: moneyString(closing),
      fingerprint: printBy.get(a.id) ?? "0|0.00|0.00",
      count: c ? { id: c.id, status: c.status, counted: s(c.countedAmount), difference: s(c.difference), stale: c.ledgerFingerprint !== (printBy.get(a.id) ?? "0|0.00|0.00") } : null,
    };
  });
  const group = (k: "cash" | "bank") => {
    const f = totals[k];
    const g = groupTotals[k];
    // opening + received − paid + transfers in − transfers out = closing (checked; shown when the view is not narrowed to a site).
    const check = g.opening.plus(f.received).minus(f.paid).plus(f.transferIn).minus(f.transferOut);
    return { opening: moneyString(g.opening), ...flowOut(f), closing: moneyString(g.closing), consistent: opts.siteId ? true : check.equals(g.closing) };
  };

  const pending = await tx.voucher.findMany({
    where: {
      AND: [opts.pendingWhere, {
        organizationId: orgId, voucherDate: day, status: { in: ["DRAFT", "PENDING_APPROVAL", "APPROVED"] }, lines: { some: { accountId: { in: ids } } },
        ...(opts.siteId ? { OR: [{ siteId: opts.siteId }, { lines: { some: { siteId: opts.siteId } } }] } : {}),
      }],
    },
    include: { category: { select: { name: true, nameGu: true } }, party: { select: { name: true, nameGu: true } }, site: { select: { code: true } } },
    orderBy: { createdAt: "asc" }, take: 200,
  });

  return {
    date: opts.date,
    accounts: accountRows,
    cash: group("cash"),
    bank: group("bank"),
    rows,
    transfers: rows.filter((r) => r.transfer),
    spending: { total: moneyString(spendTotal), byCategory: [...spendBy.values()].map((x) => ({ name: x.name, nameGu: x.nameGu, categorised: x.categorised, amount: moneyString(x.amount) })).sort((a, b) => money(b.amount).comparedTo(money(a.amount))) },
    pending: pending.map((p) => ({
      id: p.id, status: p.status, intent: p.intent, amount: s(p.totalAmount), category: p.category, party: opts.showParty ? p.party : null, site: p.site?.code ?? null,
    })),
  };
}

/**
 * Supervisor cash (ADR-0037): for each visible cash account held by a member, the balance at `to` and what happened
 * in the period — cash given to them and returned (transfers, never income or expense), money paid out and received,
 * spending by site — plus their latest cash count. The balance is the ledger balance; nothing is stored twice.
 */
export async function custodySummary(tx: Tx, orgId: string, opts: { from: string; to: string; scope: MoneyScope }) {
  const accounts = await tx.account.findMany({
    where: { organizationId: orgId, groupKey: "cash", isGroup: false, custodianMembershipId: { not: null }, ...BOOK, ...(opts.scope === "all" ? {} : { id: { in: opts.scope } }) },
    orderBy: { code: "asc" }, include: { custodian: holder },
  });
  const out = [];
  for (const a of accounts) {
    const [opening, lines, lastCount] = await Promise.all([
      tx.journalLine.aggregate({ where: { organizationId: orgId, accountId: a.id, entry: { entryDate: { lt: D(opts.from) }, ...BOOK } }, _sum: { debit: true, credit: true } }),
      tx.journalLine.findMany({
        where: { organizationId: orgId, accountId: a.id, entry: { entryDate: { gte: D(opts.from), lte: D(opts.to) }, ...BOOK } },
        include: { entry: { select: { id: true, intent: true } } },
      }),
      tx.cashDayClose.findFirst({ where: { organizationId: orgId, accountId: a.id, status: { not: "REOPENED" } }, orderBy: { closeDate: "desc" } }),
    ]);
    const f = flow();
    const spentEntryIds: string[] = [];
    for (const l of lines) {
      const dr = money(s(l.debit));
      const cr = money(s(l.credit));
      if (l.entry.intent === "TRANSFER") { f.transferIn = f.transferIn.plus(dr); f.transferOut = f.transferOut.plus(cr); }
      else {
        f.received = f.received.plus(dr);
        f.paid = f.paid.plus(cr);
        if (!cr.isZero()) spentEntryIds.push(l.entry.id);
      }
    }
    const open = money(s(opening._sum.debit)).minus(money(s(opening._sum.credit)));
    const closing = open.plus(f.received).minus(f.paid).plus(f.transferIn).minus(f.transferOut);
    const bySite = spentEntryIds.length
      ? await tx.journalLine.groupBy({
        by: ["siteId"], where: { organizationId: orgId, entryId: { in: spentEntryIds }, account: { accountClass: "EXPENSE" } }, _sum: { debit: true, credit: true },
      })
      : [];
    const siteIds = bySite.map((r) => r.siteId).filter((x): x is string => !!x);
    const sites = siteIds.length ? await tx.site.findMany({ where: { organizationId: orgId, id: { in: siteIds } }, select: { id: true, code: true, name: true, nameGu: true } }) : [];
    const siteName = new Map(sites.map((x) => [x.id, x]));
    out.push({
      accountId: a.id, code: a.code, name: a.name, nameGu: a.nameGu, status: a.status, holder: a.custodian?.user.name ?? "", membershipId: a.custodianMembershipId!,
      opening: moneyString(open), ...flowOut(f), closing: moneyString(closing),
      spendingBySite: bySite.map((r) => ({ site: r.siteId ? (siteName.get(r.siteId) ?? null) : null, amount: moneyString(money(s(r._sum.debit)).minus(money(s(r._sum.credit)))) })),
      lastCount: lastCount ? { date: ymd(lastCount.closeDate), status: lastCount.status, difference: s(lastCount.difference) } : null,
    });
  }
  return { from: opts.from, to: opts.to, accounts: out };
}

/** Cash counts (history), newest first, with a flag when entries recorded since have changed the expected cash. */
export async function dayCloseHistory(tx: Tx, orgId: string, opts: { scope: MoneyScope; accountId?: string | null; status?: "SUBMITTED" | "REVIEWED" | "REOPENED" | null; take?: number }) {
  const rows = await tx.cashDayClose.findMany({
    where: {
      organizationId: orgId, ...(opts.status ? { status: opts.status } : {}),
      accountId: { in: opts.accountId ? (opts.scope === "all" || opts.scope.includes(opts.accountId) ? [opts.accountId] : []) : opts.scope === "all" ? undefined : opts.scope },
    },
    include: { account: { select: { name: true, nameGu: true, code: true, custodian: holder } } },
    orderBy: [{ closeDate: "desc" }, { submittedAt: "desc" }],
    take: opts.take ?? 100,
  });
  const userIds = [...new Set(rows.flatMap((r) => [r.submittedById, r.reviewedById, r.reopenedById]).filter((x): x is string => !!x))];
  const users = userIds.length ? await tx.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : [];
  const nameOf = new Map(users.map((u) => [u.id, u.name]));
  const docs = rows.length
    ? await tx.attachment.groupBy({ by: ["ownerId"], where: { organizationId: orgId, ownerType: "cash_day_close", ownerId: { in: rows.map((r) => r.id) }, deletedAt: null }, _count: { _all: true } })
    : [];
  const docsBy = new Map(docs.map((d) => [d.ownerId, d._count._all]));
  const out = [];
  for (const r of rows) {
    const date = ymd(r.closeDate);
    const now = r.status === "REOPENED" ? null : await cashPosition(tx, orgId, r.accountId, date);
    out.push({
      id: r.id, accountId: r.accountId, account: { name: r.account.name, nameGu: r.account.nameGu, code: r.account.code }, holder: r.account.custodian?.user.name ?? null,
      date, status: r.status, expected: s(r.expectedAmount), counted: s(r.countedAmount), difference: s(r.difference),
      explanation: r.explanation, notes: r.notes, documents: docsBy.get(r.id) ?? 0,
      submittedBy: nameOf.get(r.submittedById) ?? "", submittedById: r.submittedById, submittedAt: r.submittedAt.toISOString(),
      reviewedBy: r.reviewedById ? (nameOf.get(r.reviewedById) ?? "") : null, reviewedAt: r.reviewedAt?.toISOString() ?? null, reviewNote: r.reviewNote,
      reopenedBy: r.reopenedById ? (nameOf.get(r.reopenedById) ?? "") : null, reopenedAt: r.reopenedAt?.toISOString() ?? null, reopenReason: r.reopenReason,
      stale: now ? now.fingerprint !== r.ledgerFingerprint : false, expectedNow: now?.expected ?? null,
    });
  }
  return out;
}

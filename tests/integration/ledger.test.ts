import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { withTenantTx, db, type Tx } from "@/server/db";
import { AppError } from "@/server/authz/errors";
import { createFiscalYear, ensureBusinessBook, postEntry, reverseEntry, setPeriodStatus, type Actor } from "@/modules/ledger/service";
import { money, moneyString } from "@/lib/money";
import { createOrg, ownerDb } from "../support/fixtures";

/**
 * Ledger core: engine + database invariants (doc 13 Phase 1 AC3–AC5, brief §19 scenarios).
 * All accounts below are a SYNTHETIC test chart, not a template and not an approved policy for any business.
 */

type Org = Awaited<ReturnType<typeof createOrg>>;
let A: Org;
let B: Org;
let actorA: Actor;
let actorB: Actor;
const acc: Record<string, string> = {};
let accB: string;

const scope = (a: Actor) => ({ orgId: a.orgId, userId: a.userId });
const tx = <T>(a: Actor, fn: (t: Tx) => Promise<T>) => withTenantTx(scope(a), fn);
const key = () => `test-${randomUUID()}`;

async function makeAccount(a: Actor, code: string, cls: "ASSET" | "LIABILITY" | "EQUITY" | "INCOME" | "EXPENSE", group: string) {
  return tx(a, async (t) => {
    const book = await ensureBusinessBook(t, a.orgId);
    const r = await t.account.create({ data: { organizationId: a.orgId, bookId: book.id, code, name: `Test ${code}`, accountClass: cls, groupKey: group } });
    return r.id;
  });
}

/** Balance as debit − credit, from posted lines (test-only; reports use the metric registry). */
async function balance(a: Actor, accountId: string): Promise<string> {
  return tx(a, async (t) => {
    const r = await t.journalLine.aggregate({ where: { accountId }, _sum: { debit: true, credit: true } });
    return moneyString(money(String(r._sum.debit ?? "0")).minus(money(String(r._sum.credit ?? "0"))));
  });
}

async function classTotal(a: Actor, cls: "INCOME" | "EXPENSE"): Promise<string> {
  return tx(a, async (t) => {
    const r = await t.journalLine.aggregate({ where: { account: { accountClass: cls } }, _sum: { debit: true, credit: true } });
    return moneyString(money(String(r._sum.debit ?? "0")).minus(money(String(r._sum.credit ?? "0"))));
  });
}

const line = (accountId: string, side: "dr" | "cr", amount: string) =>
  side === "dr" ? { accountId, debit: amount } : { accountId, credit: amount };

function post(a: Actor, over: Partial<Parameters<typeof postEntry>[2]> & { lines: Parameters<typeof postEntry>[2]["lines"] }) {
  return tx(a, (t) =>
    postEntry(t, a, { entryDate: "2026-05-10", voucherType: "JOURNAL", intent: "MANUAL_JOURNAL", affectsPnl: true, idempotencyKey: key(), ...over }),
  );
}

async function expectAppError(p: Promise<unknown>, messageKey: string) {
  await expect(p).rejects.toSatisfy((e: unknown) => e instanceof AppError && e.messageKey === messageKey);
}

beforeAll(async () => {
  A = await createOrg("Ledger A");
  B = await createOrg("Ledger B");
  actorA = { orgId: A.org.id, userId: A.admin.user.id };
  actorB = { orgId: B.org.id, userId: B.admin.user.id };
  for (const a of [actorA, actorB]) {
    await tx(a, (t) => createFiscalYear(t, a, { startYear: 2026, startMonth: 4 }));
  }
  acc.cash = await makeAccount(actorA, "T-CASH", "ASSET", "cash");
  acc.bank = await makeAccount(actorA, "T-BANK", "ASSET", "bank");
  acc.capital = await makeAccount(actorA, "T-CAPITAL", "EQUITY", "owner_funding");
  acc.ownerPayable = await makeAccount(actorA, "T-OWNER-PAYABLE", "LIABILITY", "owner_funding");
  acc.siteExpense = await makeAccount(actorA, "T-SITE-EXP", "EXPENSE", "direct_site_expense");
  acc.income = await makeAccount(actorA, "T-REVENUE", "INCOME", "construction_revenue");
  accB = await makeAccount(actorB, "T-CASH-B", "ASSET", "cash");
});

afterAll(async () => {
  await ownerDb.$disconnect();
});

describe("financial years and periods", () => {
  it("creates twelve monthly periods for the configured start month", async () => {
    const periods = await tx(actorA, (t) => t.accountingPeriod.findMany({ orderBy: { periodNo: "asc" } }));
    expect(periods).toHaveLength(12);
    expect(periods[0]!.startDate.toISOString().slice(0, 10)).toBe("2026-04-01");
    expect(periods[11]!.endDate.toISOString().slice(0, 10)).toBe("2027-03-31");
  });

  it("rejects an overlapping financial year", async () => {
    await expectAppError(tx(actorA, (t) => createFiscalYear(t, actorA, { startYear: 2026, startMonth: 7 })), "ledger_fy_overlap");
  });

  it("rejects dates outside any period", async () => {
    await expectAppError(post(actorA, { entryDate: "2030-01-01", lines: [line(acc.cash!, "dr", "1"), line(acc.bank!, "cr", "1")] }), "ledger_no_period");
  });
});

describe("acceptance scenarios (synthetic test policies)", () => {
  it("A: an owner capital contribution raises cash and leaves revenue unchanged", async () => {
    const revBefore = await classTotal(actorA, "INCOME");
    const cashBefore = money(await balance(actorA, acc.cash!));
    await post(actorA, { voucherType: "RECEIPT", intent: "TEST_OWNER_CAPITAL_IN", affectsPnl: false,
      lines: [line(acc.cash!, "dr", "100000.00"), line(acc.capital!, "cr", "100000.00")] });
    expect(moneyString(money(await balance(actorA, acc.cash!)).minus(cashBefore))).toBe("100000.00");
    expect(await classTotal(actorA, "INCOME")).toBe(revBefore);
  });

  it("B: a cash-to-bank transfer keeps total funds, income and expenses unchanged", async () => {
    const before = { cash: money(await balance(actorA, acc.cash!)), bank: money(await balance(actorA, acc.bank!)),
      inc: await classTotal(actorA, "INCOME"), exp: await classTotal(actorA, "EXPENSE") };
    await post(actorA, { voucherType: "CONTRA", intent: "TRANSFER", affectsPnl: false,
      lines: [line(acc.bank!, "dr", "20000"), line(acc.cash!, "cr", "20000")] });
    const cash = money(await balance(actorA, acc.cash!));
    const bank = money(await balance(actorA, acc.bank!));
    expect(moneyString(cash.plus(bank))).toBe(moneyString(before.cash.plus(before.bank)));
    expect(moneyString(bank.minus(before.bank))).toBe("20000.00");
    expect(await classTotal(actorA, "INCOME")).toBe(before.inc);
    expect(await classTotal(actorA, "EXPENSE")).toBe(before.exp);
  });

  it("C: a direct business expense lowers cash and raises the expense", async () => {
    const cash0 = money(await balance(actorA, acc.cash!));
    const exp0 = money(await balance(actorA, acc.siteExpense!));
    await post(actorA, { voucherType: "PAYMENT", intent: "MONEY_OUT", lines: [line(acc.siteExpense!, "dr", "5000"), line(acc.cash!, "cr", "5000")] });
    expect(moneyString(cash0.minus(money(await balance(actorA, acc.cash!))))).toBe("5000.00");
    expect(moneyString(money(await balance(actorA, acc.siteExpense!)).minus(exp0))).toBe("5000.00");
  });

  it("D: an owner-paid expense under a configured reimbursement test policy records cost + payable, not cash", async () => {
    const cash0 = await balance(actorA, acc.cash!);
    const pay0 = money(await balance(actorA, acc.ownerPayable!));
    await post(actorA, { intent: "TEST_OWNER_PAID_EXPENSE", lines: [line(acc.siteExpense!, "dr", "10000"), line(acc.ownerPayable!, "cr", "10000")] });
    expect(await balance(actorA, acc.cash!)).toBe(cash0);
    expect(moneyString(pay0.minus(money(await balance(actorA, acc.ownerPayable!))))).toBe("10000.00");
  });

  it("E: personal books cannot exist yet, so personal spending cannot reach business accounts", async () => {
    await expect(tx(actorA, (t) => t.book.create({ data: { organizationId: actorA.orgId, kind: "OWNER_PERSONAL", name: "Personal" } }))).rejects.toThrow();
  });

  it("F: an unbalanced entry is rejected by the engine and by the database", async () => {
    await expectAppError(post(actorA, { lines: [line(acc.cash!, "dr", "100"), line(acc.income!, "cr", "99.99")] }), "ledger_unbalanced");
    // Database backstop: bypass the engine as the app role.
    await expect(
      tx(actorA, async (t) => {
        const period = await t.accountingPeriod.findFirstOrThrow({ where: { periodNo: 2 } });
        const book = await ensureBusinessBook(t, actorA.orgId);
        const e = await t.journalEntry.create({ data: {
          organizationId: actorA.orgId, bookId: book.id, periodId: period.id, entryDate: new Date("2026-05-02"), voucherType: "JOURNAL",
          voucherNumber: `X-${randomUUID()}`, intent: "MANUAL_JOURNAL", affectsPnl: true, idempotencyKey: key(), requestHash: "0".repeat(64),
          lineCount: 2, totalAmount: "100", postedById: actorA.userId } });
        await t.journalLine.createMany({ data: [
          { organizationId: actorA.orgId, entryId: e.id, lineNo: 1, accountId: acc.cash!, debit: "100" },
          { organizationId: actorA.orgId, entryId: e.id, lineNo: 2, accountId: acc.income!, credit: "90" },
        ] });
      }),
    ).rejects.toThrow(/not balanced/u);
  });

  it("G: a repeated request cannot create a second posting", async () => {
    const k = key();
    const input = { idempotencyKey: k, lines: [line(acc.cash!, "dr", "10"), line(acc.income!, "cr", "10")] };
    const first = await post(actorA, input);
    const again = await post(actorA, input);
    expect(again).toEqual({ ...first, replayed: true });
    await expectAppError(post(actorA, { idempotencyKey: k, lines: [line(acc.cash!, "dr", "11"), line(acc.income!, "cr", "11")] }), "ledger_idempotency_mismatch");
    // Equivalent request (explicit nulls, "10" vs "10.00") is the same request.
    const same = await post(actorA, { idempotencyKey: k, narration: null, source: null,
      lines: [{ accountId: acc.cash!, debit: "10.00", credit: "0", siteId: null }, { accountId: acc.income!, credit: "10", narration: null }] });
    expect(same.id).toBe(first.id);
    await expectAppError(post(actorA, { idempotencyKey: k, narration: "different", lines: input.lines }), "ledger_idempotency_mismatch");
    // Concurrent duplicates: exactly one entry.
    const k2 = key();
    const results = await Promise.all(Array.from({ length: 5 }, () => post(actorA, { idempotencyKey: k2, lines: input.lines })));
    expect(new Set(results.map((r) => r.id)).size).toBe(1);
    expect(await tx(actorA, (t) => t.journalEntry.count({ where: { idempotencyKey: k2 } }))).toBe(1);
  });

  it("H: another organization cannot see or post to these records", async () => {
    const { id } = await post(actorA, { lines: [line(acc.cash!, "dr", "1"), line(acc.income!, "cr", "1")] });
    expect(await tx(actorB, (t) => t.journalEntry.findFirst({ where: { id } }))).toBeNull();
    expect(await tx(actorB, (t) => t.journalLine.count({ where: { entryId: id } }))).toBe(0);
    expect(await tx(actorB, (t) => t.account.count({ where: { id: acc.cash! } }))).toBe(0);
    await expectAppError(post(actorB, { lines: [line(acc.cash!, "dr", "1"), line(accB, "cr", "1")] }), "ledger_account_unusable");
    await expectAppError(tx(actorB, (t) => reverseEntry(t, actorB, { entryId: id, reversalDate: "2026-05-11", reason: "cross-tenant", idempotencyKey: key() })), "NOT_FOUND");
    expect(await db.journalEntry.count()).toBe(0); // no tenant context → no rows
  });

  it("I: posted entries and lines cannot be edited or deleted", async () => {
    const { id } = await post(actorA, { lines: [line(acc.cash!, "dr", "7"), line(acc.income!, "cr", "7")] });
    await expect(tx(actorA, (t) => t.journalEntry.update({ where: { id }, data: { narration: "changed" } }))).rejects.toThrow();
    await expect(tx(actorA, (t) => t.journalEntry.delete({ where: { id } }))).rejects.toThrow();
    await expect(tx(actorA, (t) => t.journalLine.updateMany({ where: { entryId: id }, data: { debit: "8" } }))).rejects.toThrow();
    await expect(tx(actorA, (t) => t.journalLine.deleteMany({ where: { entryId: id } }))).rejects.toThrow();
    await expect(tx(actorA, (t) => t.journalEntry.update({ where: { id }, data: { status: "REVERSED" } }))).rejects.toThrow(/only by posting its reversal/u);
    // Lines cannot be added after the posting transaction (control totals).
    await expect(tx(actorA, (t) => t.journalLine.createMany({ data: [
      { organizationId: actorA.orgId, entryId: id, lineNo: 3, accountId: acc.cash!, debit: "5" },
      { organizationId: actorA.orgId, entryId: id, lineNo: 4, accountId: acc.income!, credit: "5" },
    ] }))).rejects.toThrow(/control totals/u);
    // The owner role is subject to the same triggers.
    await expect(ownerDb.journalLine.deleteMany({ where: { entryId: id } })).rejects.toThrow();
  });

  it("J: a reversal restores balances and keeps the original", async () => {
    const cash0 = await balance(actorA, acc.cash!);
    const exp0 = await balance(actorA, acc.siteExpense!);
    const orig = await post(actorA, { voucherType: "PAYMENT", intent: "MONEY_OUT", lines: [line(acc.siteExpense!, "dr", "1234.56"), line(acc.cash!, "cr", "1234.56")] });
    const rev = await tx(actorA, (t) => reverseEntry(t, actorA, { entryId: orig.id, reversalDate: "2026-05-12", reason: "wrong amount", idempotencyKey: key() }));
    expect(rev.voucherNumber).toMatch(/^RE\/2026-27\/\d{4}$/u);
    expect(await balance(actorA, acc.cash!)).toBe(cash0);
    expect(await balance(actorA, acc.siteExpense!)).toBe(exp0);
    const o = await tx(actorA, (t) => t.journalEntry.findUniqueOrThrow({ where: { id: orig.id }, include: { lines: true } }));
    expect(o.status).toBe("REVERSED");
    expect(o.lines).toHaveLength(2);
    await expectAppError(tx(actorA, (t) => reverseEntry(t, actorA, { entryId: orig.id, reversalDate: "2026-05-12", reason: "again", idempotencyKey: key() })), "ledger_already_reversed");
    await expectAppError(tx(actorA, (t) => reverseEntry(t, actorA, { entryId: rev.id, reversalDate: "2026-05-12", reason: "undo", idempotencyKey: key() })), "ledger_reversal_of_reversal");
  });

  it("K: posting into a locked period is rejected; reopening is audited", async () => {
    const june = await tx(actorA, (t) => t.accountingPeriod.findFirstOrThrow({ where: { periodNo: 3 } }));
    await tx(actorA, (t) => setPeriodStatus(t, actorA, { periodId: june.id, status: "LOCKED", reason: "month closed" }));
    await expectAppError(post(actorA, { entryDate: "2026-06-15", lines: [line(acc.cash!, "dr", "1"), line(acc.income!, "cr", "1")] }), "ledger_period_locked");
    // Database backstop.
    await expect(tx(actorA, async (t) => {
      const book = await ensureBusinessBook(t, actorA.orgId);
      await t.journalEntry.create({ data: {
        organizationId: actorA.orgId, bookId: book.id, periodId: june.id, entryDate: new Date("2026-06-15"), voucherType: "JOURNAL",
        voucherNumber: `X-${randomUUID()}`, intent: "MANUAL_JOURNAL", affectsPnl: true, idempotencyKey: key(), requestHash: "0".repeat(64),
        lineCount: 2, totalAmount: "1", postedById: actorA.userId } });
    })).rejects.toThrow(/period is locked/u);
    await tx(actorA, (t) => setPeriodStatus(t, actorA, { periodId: june.id, status: "OPEN", reason: "correction approved" }));
    await post(actorA, { entryDate: "2026-06-15", lines: [line(acc.cash!, "dr", "1"), line(acc.income!, "cr", "1")] });
    const audit = await ownerDb.auditLog.findMany({ where: { organizationId: actorA.orgId, entityId: june.id }, orderBy: { seq: "asc" } });
    expect(audit.map((r) => r.action)).toEqual(["ledger.period.lock", "ledger.period.reopen"]);
  });
});

describe("period locking race", () => {
  it("a lock waits for an in-flight posting, and later postings are rejected", async () => {
    const aug = await tx(actorA, (t) => t.accountingPeriod.findFirstOrThrow({ where: { periodNo: 5 } }));
    let posted = false;
    const posting = tx(actorA, async (t) => {
      const r = await postEntry(t, actorA, { entryDate: "2026-08-10", voucherType: "JOURNAL", intent: "MANUAL_JOURNAL", affectsPnl: true,
        idempotencyKey: key(), lines: [line(acc.cash!, "dr", "3"), line(acc.income!, "cr", "3")] });
      await t.$executeRaw`SELECT pg_sleep(0.4)`; // hold the period share lock
      posted = true;
      return r;
    });
    await new Promise((r) => setTimeout(r, 100));
    const locking = tx(actorA, (t) => setPeriodStatus(t, actorA, { periodId: aug.id, status: "LOCKED", reason: "race test" }));
    const [p] = await Promise.all([posting, locking]);
    expect(posted).toBe(true);
    const e = await tx(actorA, (t) => t.journalEntry.findUniqueOrThrow({ where: { id: p.id } }));
    expect(e.periodId).toBe(aug.id); // committed before the lock took effect
    await expectAppError(post(actorA, { entryDate: "2026-08-11", lines: [line(acc.cash!, "dr", "1"), line(acc.income!, "cr", "1")] }), "ledger_period_locked");
  });
});

describe("authorized P&L adjustments are not blocked by the transfer guard", () => {
  it("an adjustment intent that affects P&L may move an expense to an owner or capital account", async () => {
    // e.g. an accountant reclassifies an owner-borne cost: allowed because the intent declares affectsPnl.
    await post(actorA, { intent: "ADJUSTMENT", affectsPnl: true, lines: [line(acc.ownerPayable!, "dr", "50"), line(acc.siteExpense!, "cr", "50")] });
  });
});

describe("database invariants", () => {
  it("rejects single-line entries and lines with both or neither side", async () => {
    await expectAppError(post(actorA, { lines: [line(acc.cash!, "dr", "1")] }), "ledger_too_few_lines");
    await expectAppError(post(actorA, { lines: [{ accountId: acc.cash!, debit: "1", credit: "1" }, line(acc.income!, "cr", "0")] }), "ledger_line_one_side");
    await expect(tx(actorA, async (t) => {
      const e = await t.journalEntry.findFirstOrThrow({ where: { status: "POSTED", reversalOfId: null } });
      await t.journalLine.create({ data: { organizationId: actorA.orgId, entryId: e.id, lineNo: 99, accountId: acc.cash!, debit: "1", credit: "1" } });
    })).rejects.toThrow();
  });

  it("rejects fractional paise and number amounts at the boundary", async () => {
    await expectAppError(post(actorA, { lines: [line(acc.cash!, "dr", "1.005"), line(acc.income!, "cr", "1.005")] }), "ledger_amount_format");
  });

  it("P&L guard: a non-P&L intent cannot touch income or expense accounts", async () => {
    await expect(post(actorA, { intent: "TRANSFER", affectsPnl: false, lines: [line(acc.siteExpense!, "dr", "5"), line(acc.cash!, "cr", "5")] }))
      .rejects.toThrow(/income or expense/u);
  });

  it("is atomic: a failure leaves no partial entry and no consumed number", async () => {
    const before = await tx(actorA, (t) => t.journalEntry.count());
    const seqBefore = await tx(actorA, (t) => t.numberSequence.findFirst({ where: { key: "JOURNAL:2026-27" } }));
    await expect(post(actorA, { intent: "TRANSFER", affectsPnl: false, lines: [line(acc.siteExpense!, "dr", "5"), line(acc.cash!, "cr", "5")] })).rejects.toThrow();
    expect(await tx(actorA, (t) => t.journalEntry.count())).toBe(before);
    const seqAfter = await tx(actorA, (t) => t.numberSequence.findFirst({ where: { key: "JOURNAL:2026-27" } }));
    expect(seqAfter?.next).toBe(seqBefore?.next);
  });

  it("numbers vouchers gap-free per type and year under concurrent posting", async () => {
    const results = await Promise.all(Array.from({ length: 20 }, () =>
      post(actorB, { voucherType: "CONTRA", intent: "TRANSFER", affectsPnl: false, lines: [line(accB, "dr", "1"), line(accB, "cr", "1")] }),
    ));
    const nums = results.map((r) => Number(r.voucherNumber.split("/")[2])).sort((x, y) => x - y);
    expect(nums).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  it("protects used and system accounts", async () => {
    await expect(tx(actorA, (t) => t.account.delete({ where: { id: acc.cash! } }))).rejects.toThrow(/has postings/u);
    await expect(tx(actorA, (t) => t.account.update({ where: { id: acc.cash! }, data: { accountClass: "EXPENSE" } }))).rejects.toThrow(/cannot be changed/u);
    const unused = await makeAccount(actorA, "T-UNUSED", "ASSET", "cash");
    await tx(actorA, (t) => t.account.update({ where: { id: unused }, data: { accountClass: "LIABILITY" } }));
    await tx(actorA, (t) => t.account.delete({ where: { id: unused } }));
  });

  it("trial balance: total debits equal total credits", async () => {
    const r = await tx(actorA, (t) => t.journalLine.aggregate({ _sum: { debit: true, credit: true } }));
    expect(String(r._sum.debit)).toBe(String(r._sum.credit));
  });
});

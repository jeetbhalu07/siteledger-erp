/**
 * Phase 2 Package 4 (P2-M8, P2-M9): Daily Rojmel, supervisor cash custody and day-end cash counts.
 * SYNTHETIC organizations, people, accounts and amounts only; the real contractor organization is never touched.
 * N9 is unresolved: these tests also prove that a cash count never creates an entry or changes a balance.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { RequestContext } from "@/server/auth/session";
import { BASE_JPEG } from "../support/images";

const current: { ctx: RequestContext | null } = { ctx: null };
vi.mock("@/server/auth/session", () => ({ getRequestContext: async () => current.ctx, getCurrentSession: async () => current.ctx?.session ?? null }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": "vitest", "x-request-id": "phase2-rojmel" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const acc = await import("@/features/accounting/actions");
const cat = await import("@/features/categories/actions");
const sites = await import("@/features/sites/actions");
const biz = await import("@/features/business/actions");
const cash = await import("@/features/cash/actions");
const { categoriesData } = await import("@/features/categories/queries");
const { quickEntryData } = await import("@/features/accounting/quick");
const { rojmelData, dayClosesData, custodyData } = await import("@/features/cash/queries");
const { uploadFile, readFile } = await import("@/server/files/service");
const { withTenantTx } = await import("@/server/db");
const { createFiscalYear, setPeriodStatus } = await import("@/modules/ledger/service");
const { createDraft, postVoucher, reverseVoucher } = await import("@/modules/vouchers/service");
const { ledgerInvariants, CURRENT_COUNTS_SQL } = await import("@/modules/ledger/invariants");
const pg = (await import("pg")).default;
const setup = await import("@/modules/setup/service");
const { provisionChart, resolveRole } = await import("@/modules/coa/service");
const { accountStatement, moneyAccountBalances, reconciliationChecks, trialBalance } = await import("@/modules/reports/metrics/ledger");
const { cashPosition } = await import("@/modules/reports/metrics/rojmel");
const { addMember, contextFor, createOrg, info, ownerDb } = await import("../support/fixtures");

type Ctx = RequestContext;
let orgId: string;
let admin: { orgId: string; userId: string };
let owner: Ctx;
let accountant: Ctx;
let sup1: Ctx;
let sup2: Ctx;
let clerk: Ctx;
let other: Ctx;
let office: string;
let bank: string;
let custody1: string;
let custody2: string;
let advanceVendor: string;
let siteA: string;
let siteB: string;
let custodySpend: string;
let s1Membership: string;
let s2Membership: string;
const cats = { material: "", advance: "" };
const D1 = "2026-12-01";
const D2 = "2026-12-02";
const D3 = "2026-12-03";
const D4 = "2026-12-04";

const as = (c: Ctx) => { current.ctx = c; };
const tx = <T>(fn: Parameters<typeof withTenantTx<T>>[1]) => withTenantTx({ orgId, userId: admin.userId }, fn);
async function ok<T>(p: Promise<{ ok: boolean; data?: T; error?: unknown }>): Promise<T> {
  const r = await p;
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r)}`);
  return r.data as T;
}
async function err(p: Promise<{ ok: boolean; error?: { code: string; messageKey?: string } }>) {
  const r = await p;
  expect(r.ok).toBe(false);
  return r.error!;
}
/** Saves an entry; `finish` by the owner records it (no approval rules exist in this organization). */
const save = (c: Ctx, intent: string, payload: Record<string, unknown>, finish = true) => {
  as(c);
  return ok<{ id: string; status: string }>(acc.saveEntryAction({ intent: intent as never, payload, clientKey: randomUUID(), finish }));
};
const transfer = (c: Ctx, date: string, amount: string, from: string, to: string, finish = true) =>
  save(c, "TRANSFER", { voucherDate: date, amount, fromAccountId: from, toAccountId: to }, finish);
const spend = (c: Ctx, date: string, amount: string, moneyAccountId: string, siteId: string, mode = "CASH", finish = true) =>
  save(c, "MONEY_OUT", { voucherDate: date, amount, categoryId: cats.material, siteId, paymentMode: mode, moneyAccountId }, finish);
const postAs = async (c: Ctx, id: string) => { as(c); await ok(acc.postEntryAction({ id })); };
const day = (c: Ctx, date: string, o: { accountId?: string | null; siteId?: string | null } = {}) => rojmelData(c, { date, accountId: o.accountId ?? null, siteId: o.siteId ?? null });
const journals = () => ownerDb.journalEntry.count({ where: { organizationId: orgId } });
const vouchers = () => ownerDb.voucher.count({ where: { organizationId: orgId } });
const position = (accountId: string, date: string) => tx((t) => cashPosition(t, orgId, accountId, date));
const count = (c: Ctx, accountId: string, date: string, counted: string, fingerprint: string, extra: Record<string, unknown> = {}) => {
  as(c);
  return cash.submitDayCloseAction({ accountId, date, counted, fingerprint, explanation: null, notes: null, attachmentIds: [], ...extra });
};

beforeAll(async () => {
  const made = await createOrg("Phase2 Rojmel");
  orgId = made.org.id;
  admin = { orgId, userId: made.admin.user.id };
  await tx((t) => setup.saveProfile(t, admin, { legalName: "Phase2 Rojmel Test Business" }));
  await tx((t) => setup.setLegalStructure(t, admin, "PROPRIETORSHIP"));
  const o = await tx((t) => setup.saveOwner(t, admin, { name: "Test Proprietor", role: "PROPRIETOR" as never, profitSharePct: "" }));
  await tx((t) => setup.confirmOwner(t, admin, o.id));
  await tx((t) => setup.setPolicy(t, admin, "tax.gst.registration", { status: "NONE" }, "2026-04-01"));
  await tx((t) => setup.setPolicy(t, admin, "fy.startMonth", 4, "2026-04-01"));
  await tx((t) => createFiscalYear(t, admin, { startYear: 2026, startMonth: 4 }));
  await tx((t) => provisionChart(t, admin, { includeOptional: [] }));
  office = await tx((t) => resolveRole(t, orgId, "CASH_DEFAULT"));
  advanceVendor = await tx((t) => resolveRole(t, orgId, "ADVANCE_VENDOR"));
  await tx((t) => setup.setPolicy(t, admin, "coa.templateApproval", { templateKey: "PROPRIETORSHIP", templateVersion: "v1", approvedByName: "Test CA (fixture)", approvedOn: "2026-04-01" }, "2026-04-01"));
  await tx((t) => setup.activateAccounting(t, admin));

  owner = await contextFor(orgId, (await addMember(orgId, ["owner"], { allSites: true, totp: true })).user.id);
  accountant = await contextFor(orgId, (await addMember(orgId, ["accountant"], { allSites: true, totp: true })).user.id);
  const s1 = await addMember(orgId, ["site_supervisor"]);
  const s2 = await addMember(orgId, ["site_supervisor"]);
  s1Membership = s1.membership.id;
  s2Membership = s2.membership.id;
  as(owner);
  siteA = (await ok<{ id: string }>(sites.createSiteAction({ code: "P4-A", name: "Synthetic Site A", supervisorMembershipId: s1.membership.id }))).id;
  siteB = (await ok<{ id: string }>(sites.createSiteAction({ code: "P4-B", name: "Synthetic Site B", supervisorMembershipId: s2.membership.id }))).id;
  sup1 = await contextFor(orgId, s1.user.id);
  sup2 = await contextFor(orgId, s2.user.id);
  clerk = await contextFor(orgId, (await addMember(orgId, ["data_entry"])).user.id);
  await ok(cat.addStarterCategoriesAction({ keys: ["material", "client_advance"] }));
  const list = (await categoriesData(owner, { q: "", direction: "", status: "" })).categories;
  cats.material = list.find((c) => c.name === "Material")!.id;
  cats.advance = list.find((c) => c.name === "Advance from client")!.id;
  for (const id of Object.values(cats)) await ok(cat.approveCategoryAction({ id }));
  bank = (await ok<{ id: string }>(biz.createMoneyAccountAction({ kind: "BANK", name: "Synthetic Bank", nameGu: "", bankName: "Synthetic Bank", branch: "", bankKind: "CURRENT", accountLast4: "", ifsc: "" }))).id;
  const o2 = await createOrg("Phase2 Rojmel Other");
  other = await contextFor(o2.org.id, (await addMember(o2.org.id, ["owner"], { allSites: true, totp: true })).user.id);
});

afterAll(async () => {
  current.ctx = null;
  await ownerDb.$disconnect();
});

describe("supervisor cash custody (P2-M9, ADR-0037)", () => {
  it("only cash/bank managers add one; one per member, same organization; the on/off switch is the owner's", async () => {
    as(sup1);
    expect((await err(cash.createCustodyAccountAction({ membershipId: s1Membership, name: "Cash with S1" }))).code).toBe("FORBIDDEN");
    as(owner);
    custody1 = (await ok<{ id: string }>(cash.createCustodyAccountAction({ membershipId: s1Membership, name: "Cash with S1", nameGu: "S1 પાસે રોકડ" }))).id;
    expect((await err(cash.createCustodyAccountAction({ membershipId: s1Membership, name: "Again" }))).messageKey).toBe("cash_custody_exists");
    expect((await err(cash.createCustodyAccountAction({ membershipId: other.auth.membershipId, name: "Elsewhere" }))).messageKey).toBe("cash_custody_member");
    // Turning it off is the owner's decision (accounting.policy.manage), not the accountant's.
    as(accountant);
    expect((await err(cash.setCustodyPolicyAction({ enabled: false }))).code).toBe("FORBIDDEN");
    as(owner);
    await ok(cash.setCustodyPolicyAction({ enabled: false }));
    expect((await err(cash.createCustodyAccountAction({ membershipId: s2Membership, name: "Cash with S2" }))).messageKey).toBe("cash_custody_off");
    await ok(cash.setCustodyPolicyAction({ enabled: true }));
    custody2 = (await ok<{ id: string }>(cash.createCustodyAccountAction({ membershipId: s2Membership, name: "Cash with S2" }))).id;
    const a = await ownerDb.account.findUniqueOrThrow({ where: { id: custody1 } });
    expect(a).toMatchObject({ groupKey: "cash", custodianMembershipId: s1Membership, accountClass: "ASSET" });
    // Starts at zero: there is no opening amount anywhere.
    expect((await position(custody1, D1)).expected).toBe("0.00");
    expect(await ownerDb.auditLog.count({ where: { organizationId: orgId, action: "cash.custody.create" } })).toBe(2);
  });

  it("the database keeps the holder fixed, on cash accounts only, and within the organization", async () => {
    await expect(ownerDb.account.update({ where: { id: custody1 }, data: { custodianMembershipId: s2Membership } })).rejects.toThrow(/cannot be changed/u);
    await expect(ownerDb.account.update({ where: { id: custody1 }, data: { custodianMembershipId: null } })).rejects.toThrow(/cannot be changed/u);
    const book = (await ownerDb.account.findUniqueOrThrow({ where: { id: office } })).bookId;
    await expect(ownerDb.account.create({ data: { organizationId: orgId, bookId: book, code: "1299", name: "x", accountClass: "ASSET", groupKey: "bank", custodianMembershipId: s1Membership } }))
      .rejects.toThrow(/account_custodian_cash_only/u);
    await expect(ownerDb.account.create({ data: { organizationId: orgId, bookId: book, code: "1199", name: "x", accountClass: "ASSET", groupKey: "cash", custodianMembershipId: other.auth.membershipId } }))
      .rejects.toMatchObject({ code: "P2003" }); // the guard raises SQLSTATE 23503: that membership exists, in another organization
    expect(await ownerDb.membership.count({ where: { id: other.auth.membershipId } })).toBe(1);
  });

  it("supervisors use only their own cash; the entry screens offer only theirs; another organization sees nothing", async () => {
    const q2 = await quickEntryData(sup2);
    expect(q2.money.map((m) => m.id)).toContain(custody2);
    expect(q2.money.map((m) => m.id)).not.toContain(custody1);
    expect(q2.defaults.cash).toBe(custody2);
    as(sup2);
    expect((await err(acc.saveEntryAction({ intent: "MONEY_OUT", payload: { voucherDate: D1, amount: "10", categoryId: cats.material, siteId: siteB, paymentMode: "CASH", moneyAccountId: custody1 }, clientKey: randomUUID(), finish: false }))).messageKey)
      .toBe("cash_custody_not_yours");
    expect((await err(acc.saveEntryAction({ intent: "TRANSFER", payload: { voucherDate: D1, amount: "10", fromAccountId: custody1, toAccountId: office }, clientKey: randomUUID(), finish: false }))).messageKey)
      .toBe("cash_custody_not_yours");
    // The owner sees every site and may use any account (e.g. to give cash).
    expect((await quickEntryData(owner)).money.map((m) => m.id)).toEqual(expect.arrayContaining([office, bank, custody1, custody2]));
    // Give/return links pre-fill only accounts the user may use.
    expect((await quickEntryData(sup2, { from: custody1, to: office })).transferPrefill).toEqual({ fromAccountId: null, toAccountId: office });
    expect((await custodyData(other, { from: D1, to: D4 })).accounts).toHaveLength(0);
    expect((await custodyData(sup2, { from: D1, to: D4 })).accounts.map((a) => a.accountId)).toEqual([custody2]);
  });
});

describe("Daily Rojmel (P2-M8)", () => {
  let pendingDraft: string;

  it("builds a synthetic day: client advance, cash to the supervisor, spending, an advance, cash to bank, cash returned", async () => {
    await save(owner, "MONEY_IN", { voucherDate: D1, amount: "50000.00", categoryId: cats.advance, siteId: siteA, paymentMode: "CASH", moneyAccountId: office });
    const tb0 = await tx((t) => trialBalance(t, orgId, { asOf: D1 }));
    await transfer(owner, D2, "10000.00", office, custody1);
    const d = await spend(sup1, D2, "1500.50", custody1, siteA, "CASH", false);
    expect(d.status).toBe("DRAFT");
    custodySpend = d.id;
    await postAs(owner, d.id);
    await transfer(owner, D2, "20000.00", office, bank);
    await save(owner, "MONEY_OUT", { voucherDate: D2, amount: "3000.00", otherAccountId: advanceVendor, paymentMode: "CASH", moneyAccountId: office });
    await spend(owner, D2, "2000.00", bank, siteB, "BANK");
    pendingDraft = (await spend(sup1, D2, "700.00", custody1, siteA, "CASH", false)).id;
    const back = await transfer(sup1, D2, "500.00", custody1, office, false);
    await postAs(owner, back.id);
    // Giving and returning cash never touch income or spending.
    const lines = await ownerDb.journalLine.findMany({ where: { organizationId: orgId, entry: { intent: "TRANSFER" } }, include: { account: true } });
    expect(lines.length).toBe(6);
    expect(lines.every((l) => l.account.groupKey === "cash" || l.account.groupKey === "bank")).toBe(true);
    const tb1 = await tx((t) => trialBalance(t, orgId, { asOf: D2 }));
    const pnl = (tb: typeof tb0) => tb.rows.filter((r) => r.accountClass === "INCOME").map((r) => r.balance);
    expect(pnl(tb1)).toEqual(pnl(tb0));
  });

  it("owner's day: opening/closing equal the cash book; received, paid and own-account moves apart; drafts excluded", async () => {
    const r = await day(owner, D2);
    expect(r.cash).toEqual({ opening: "50000.00", received: "0.00", paid: "4500.50", transferIn: "0.00", transferOut: "20000.00", closing: "25499.50", consistent: true });
    expect(r.bank).toEqual({ opening: "0.00", received: "0.00", paid: "2000.00", transferIn: "20000.00", transferOut: "0.00", closing: "18000.00", consistent: true });
    const by = new Map(r.accounts.map((a) => [a.accountId, a]));
    expect(by.get(office)).toMatchObject({ opening: "50000.00", amountIn: "500.00", amountOut: "33000.00", closing: "17500.00", holder: null });
    expect(by.get(custody1)).toMatchObject({ opening: "0.00", amountIn: "10000.00", amountOut: "2000.50", closing: "7999.50" });
    expect(by.get(custody1)!.holder).toBeTruthy();
    expect(by.get(bank)).toMatchObject({ closing: "18000.00" });
    // Parity with the cash book and the balances report (metric registry).
    for (const id of [office, custody1, custody2, bank]) {
      const st = await tx((t) => accountStatement(t, orgId, id, { from: D2, to: D2 }));
      expect({ opening: by.get(id)!.opening, closing: by.get(id)!.closing }).toEqual({ opening: st.opening, closing: st.closing });
    }
    const bal = await tx((t) => moneyAccountBalances(t, orgId, { asOf: D2 }));
    expect(bal.totalCash).toBe(r.cash.closing);
    expect(bal.totalBank).toBe(r.bank.closing);
    // Transfers are listed apart; cash-to-cash moves cancel out in the combined cash figures.
    expect(r.transfers).toHaveLength(3);
    expect(r.rows.filter((x) => !x.transfer)).toHaveLength(3);
    // Only expense lines count as spending: the supplier advance (3000) is money out, not spending.
    expect(r.spending.total).toBe("3500.50");
    expect(r.spending.byCategory).toEqual([{ name: "Material", nameGu: "માલસામાન", categorised: true, amount: "3500.50" }]);
    // Not yet recorded: listed apart, in no total.
    expect(r.pending.map((p) => p.id)).toEqual([pendingDraft]);
    expect(r.pending[0]).toMatchObject({ status: "DRAFT", amount: "700.00" });
    // The day before: the client advance is money received, not income.
    const r1 = await day(owner, D1);
    expect(r1.cash).toMatchObject({ opening: "0.00", received: "50000.00", closing: "50000.00" });
    expect(r1.spending.total).toBe("0.00");
  });

  it("a supervisor sees only their own cash; another supervisor and another organization see none of it", async () => {
    const r = await day(sup1, D2);
    expect(r.seesAll).toBe(false);
    expect(r.accounts.map((a) => a.accountId)).toEqual([custody1]);
    expect(r.cash).toEqual({ opening: "0.00", received: "0.00", paid: "1500.50", transferIn: "10000.00", transferOut: "500.00", closing: "7999.50", consistent: true });
    expect(r.bank.closing).toBe("0.00");
    expect(r.rows).toHaveLength(3);
    expect(r.spending.total).toBe("1500.50");
    expect(r.pending.map((p) => p.id)).toEqual([pendingDraft]);
    const r2 = await day(sup2, D2);
    expect(r2.accounts.map((a) => a.accountId)).toEqual([custody2]);
    expect(r2.rows).toHaveLength(0);
    expect(r2.pending).toHaveLength(0);
    // Asking for someone else's account by id shows nothing.
    expect((await day(sup2, D2, { accountId: custody1 })).accounts).toHaveLength(0);
    const ro = await day(other, D2);
    expect(ro.accounts).toHaveLength(0);
    expect(ro.rows).toHaveLength(0);
    // A data-entry user holds no cash: nothing to show.
    expect((await day(clerk, D2)).accounts).toHaveLength(0);
  });

  it("the site view lists that site's entries only; a supervisor cannot ask for a site they do not have", async () => {
    const a = await day(owner, D2, { siteId: siteA });
    expect(a.siteId).toBe(siteA);
    expect(a.rows.map((x) => x.number)).toHaveLength(1);
    expect(a.spending.total).toBe("1500.50");
    expect(a.pending.map((p) => p.id)).toEqual([pendingDraft]);
    const b = await day(owner, D2, { siteId: siteB });
    expect(b.spending.total).toBe("2000.00");
    const s = await day(sup1, D2, { siteId: siteB });
    expect(s.siteId).toBeNull();
  });

  it("supervisor cash summary: given and returned are moves, spending is by site; balance equals the cash book", async () => {
    const c = await custodyData(owner, { from: D1, to: D2 });
    const s1 = c.accounts.find((a) => a.accountId === custody1)!;
    expect(s1).toMatchObject({ opening: "0.00", transferIn: "10000.00", transferOut: "500.00", paid: "1500.50", received: "0.00", closing: "7999.50" });
    expect(s1.spendingBySite).toEqual([{ site: expect.objectContaining({ id: siteA }), amount: "1500.50" }]);
    expect((await tx((t) => accountStatement(t, orgId, custody1, { from: D1, to: D2 }))).closing).toBe(s1.closing);
    const own = await custodyData(sup1, { from: D1, to: D2 });
    expect(own.accounts.map((a) => a.accountId)).toEqual([custody1]);
    expect(own.canGive).toBe(false);
    expect(own.canReturnOwn).toBe(true);
    expect(custodySpend).toBeTruthy();
  });
});

describe("day-end cash count (P2-M8, ADR-0040, N9 record-only)", () => {
  let officeCount: string;
  let custodyCount: string;

  it("records counted cash against the ledger's expected cash, exact to the paisa; a difference needs an explanation", async () => {
    const j0 = await journals();
    const v0 = await vouchers();
    const p = await position(custody1, D2);
    expect(p.expected).toBe("7999.50");
    custodyCount = (await ok<{ id: string; expected: string; difference: string }>(count(sup1, custody1, D2, "7999.50", p.fingerprint))).id;
    const po = await position(office, D2);
    expect((await err(count(owner, office, D2, "17499.99", po.fingerprint))).messageKey).toBe("cash_close_explain");
    const r = await ok<{ id: string; difference: string }>(count(owner, office, D2, "17499.99", po.fingerprint, { explanation: "Synthetic: one paisa short" }));
    officeCount = r.id;
    expect(r.difference).toBe("-0.01");
    const row = await ownerDb.cashDayClose.findUniqueOrThrow({ where: { id: officeCount } });
    expect([row.expectedAmount.toString(), row.countedAmount.toString(), row.difference.toString()]).toEqual(["17500", "17499.99", "-0.01"]);
    // N9: nothing was posted, created or adjusted.
    expect(await journals()).toBe(j0);
    expect(await vouchers()).toBe(v0);
    expect((await position(office, D2)).expected).toBe("17500.00");
    // The database refuses an unexplained difference or a wrong difference.
    await expect(ownerDb.cashDayClose.create({ data: { organizationId: orgId, accountId: office, closeDate: new Date(`${D1}T00:00:00Z`), expectedAmount: "1", countedAmount: "2", difference: "1", ledgerFingerprint: "x", submittedById: owner.auth.userId } }))
      .rejects.toThrow(/cash_day_close_explained/u);
    await expect(ownerDb.cashDayClose.create({ data: { organizationId: orgId, accountId: office, closeDate: new Date(`${D1}T00:00:00Z`), expectedAmount: "1", countedAmount: "2", difference: "5", ledgerFingerprint: "x", explanation: "abc", submittedById: owner.auth.userId } }))
      .rejects.toThrow(/cash_day_close_difference/u);
    await expect(ownerDb.cashDayClose.create({ data: { organizationId: orgId, accountId: bank, closeDate: new Date(`${D1}T00:00:00Z`), expectedAmount: "0", countedAmount: "0", difference: "0", ledgerFingerprint: "x", submittedById: owner.auth.userId } }))
      .rejects.toThrow(/counts a cash account/u);
  });

  it("who may count: holders count their own cash; nobody counts what they cannot see; no future dates; inactive organizations cannot", async () => {
    const p = await position(office, D3);
    expect((await err(count(sup1, office, D3, "0", p.fingerprint))).code).toBe("NOT_FOUND");
    expect((await err(count(sup2, custody1, D3, "0", p.fingerprint))).code).toBe("NOT_FOUND");
    expect((await err(count(clerk, office, D3, "0", p.fingerprint))).code).toBe("FORBIDDEN");
    expect((await err(count(owner, office, "2099-01-01", "0", p.fingerprint))).messageKey).toBe("cash_close_future");
    expect((await err(count(owner, bank, D3, "0", p.fingerprint))).code).toBe("NOT_FOUND");
    // The other organization has not started recording: no count at all (its accounting stays inactive).
    const o = await err(count(other, randomUUID(), D3, "0", "x"));
    expect(o.messageKey).toBe("cash_close_not_active");
  });

  it("one live count per account and day, also under concurrent submissions; stale figures are refused", async () => {
    expect((await err(count(sup1, custody1, D2, "7999.50", (await position(custody1, D2)).fingerprint))).messageKey).toBe("cash_close_exists");
    const p = await position(custody1, D3);
    as(sup1);
    const results = await Promise.all([1, 2, 3].map(() => cash.submitDayCloseAction({ accountId: custody1, date: D3, counted: p.expected, fingerprint: p.fingerprint, explanation: null, notes: null, attachmentIds: [] })));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok).map((r) => (r as { error: { messageKey?: string } }).error.messageKey)).toEqual(["cash_close_exists", "cash_close_exists"]);
    // Entries recorded after the user looked make their figure stale.
    const before = await position(office, D3);
    await transfer(owner, D3, "1000.00", office, bank);
    expect((await err(count(owner, office, D3, before.expected, before.fingerprint))).messageKey).toBe("cash_close_stale");
    const now = await position(office, D3);
    expect(now.expected).toBe("16500.00");
    await ok(count(owner, office, D3, "16500.00", now.fingerprint));
  });

  it("review: someone else, with the review permission, while the figures are unchanged (app and database)", async () => {
    as(sup1);
    expect((await err(cash.reviewDayCloseAction({ id: custodyCount, note: null }))).code).toBe("FORBIDDEN");
    as(owner);
    expect((await err(cash.reviewDayCloseAction({ id: officeCount, note: null }))).messageKey).toBe("cash_close_own");
    await expect(ownerDb.cashDayClose.update({ where: { id: officeCount }, data: { status: "REVIEWED", reviewedById: owner.auth.userId, reviewedAt: new Date() } }))
      .rejects.toThrow(/cash_day_close_review_sod/u);
    as(accountant);
    await ok(cash.reviewDayCloseAction({ id: custodyCount, note: "Synthetic check" }));
    expect((await err(cash.reviewDayCloseAction({ id: custodyCount, note: null }))).messageKey).toBe("cash_close_not_submitted");
    // Counted figures are frozen; counts are never deleted.
    await expect(ownerDb.cashDayClose.update({ where: { id: custodyCount }, data: { countedAmount: "1" } })).rejects.toThrow(/cannot be changed/u);
    await expect(ownerDb.cashDayClose.update({ where: { id: custodyCount }, data: { status: "SUBMITTED", reviewedById: null, reviewedAt: null } })).rejects.toThrow();
    await expect(ownerDb.cashDayClose.delete({ where: { id: custodyCount } })).rejects.toThrow(/records are kept/u);
    expect(await ownerDb.auditLog.count({ where: { organizationId: orgId, action: "cash.close.review", entityId: custodyCount } })).toBe(1);
  });

  it("back-dated entries and reversals: recording is not blocked, the count is flagged, review waits for a recount", async () => {
    // A back-dated entry on a counted (submitted) day.
    const j0 = await journals();
    await spend(owner, D2, "100.00", office, siteA);
    expect(await journals()).toBe(j0 + 1);
    as(accountant);
    expect((await err(cash.reviewDayCloseAction({ id: officeCount, note: null }))).messageKey).toBe("cash_close_changed");
    const hist = await dayClosesData(accountant, { accountId: office, status: null });
    expect(hist.rows.find((r) => r.id === officeCount)).toMatchObject({ stale: true, expectedNow: "17400.00", expected: "17500.00" });
    // Reopen (reason, audited), then count again: the old count stays as history.
    expect((await err(cash.reopenDayCloseAction({ id: officeCount, reason: "x" }))).code).toBe("VALIDATION");
    as(sup1);
    expect((await err(cash.reopenDayCloseAction({ id: officeCount, reason: "Synthetic recount" }))).code).toBe("FORBIDDEN");
    as(accountant);
    await ok(cash.reopenDayCloseAction({ id: officeCount, reason: "Synthetic: back-dated bill" }));
    expect((await err(cash.reopenDayCloseAction({ id: officeCount, reason: "again" }))).messageKey).toBe("cash_close_reopened");
    const p = await position(office, D2);
    await ok(count(owner, office, D2, "17400.00", p.fingerprint));
    const after = await dayClosesData(owner, { accountId: office, status: null });
    expect(after.rows.filter((r) => r.date === D2).map((r) => r.status).sort()).toEqual(["REOPENED", "SUBMITTED"]);
    expect(await ownerDb.auditLog.count({ where: { organizationId: orgId, action: "cash.close.reopen", entityId: officeCount } })).toBe(1);
    // A reversal dated on a reviewed day flags that count too (the supervisor's reviewed count of D2).
    await tx((t) => reverseVoucher(t, admin, { id: custodySpend, reason: "Synthetic reversal", reversalDate: D2 }));
    const h2 = await dayClosesData(owner, { accountId: custody1, status: "REVIEWED" });
    expect(h2.rows.find((r) => r.id === custodyCount)).toMatchObject({ stale: true, expectedNow: "9500.00" });
    // A reversal dated later leaves earlier counts as they are.
    const d3 = (await dayClosesData(owner, { accountId: custody1, status: "SUBMITTED" })).rows.find((r) => r.date === D3)!;
    expect(d3.stale).toBe(true); // D3 includes D2's reversal (cumulative position)
    const p4 = await position(custody1, D4);
    await ok(count(sup1, custody1, D4, p4.expected, p4.fingerprint));
    await spend(owner, "2026-12-05", "10.00", custody1, siteA);
    const d4 = (await dayClosesData(owner, { accountId: custody1, status: "SUBMITTED" })).rows.find((r) => r.date === D4)!;
    expect(d4.stale).toBe(false);
  });

  it("locked months: no new counts and no reopening; unlocking restores both", async () => {
    const nov = await ownerDb.accountingPeriod.findFirstOrThrow({ where: { organizationId: orgId, startDate: new Date("2026-11-01T00:00:00Z") } });
    const p = await position(office, "2026-11-25");
    const early = await ok<{ id: string }>(count(owner, office, "2026-11-25", "0", p.fingerprint));
    await tx((t) => setPeriodStatus(t, admin, { periodId: nov.id, status: "LOCKED", reason: "Synthetic lock for test" }));
    try {
      const p2 = await position(office, "2026-11-20");
      expect((await err(count(owner, office, "2026-11-20", "0", p2.fingerprint))).messageKey).toBe("cash_close_period_locked");
      as(accountant);
      expect((await err(cash.reopenDayCloseAction({ id: early.id, reason: "Synthetic reopen" }))).messageKey).toBe("cash_close_period_locked");
    } finally {
      await tx((t) => setPeriodStatus(t, admin, { periodId: nov.id, status: "OPEN", reason: "Synthetic reopen for test" }));
    }
    as(accountant);
    await ok(cash.reopenDayCloseAction({ id: early.id, reason: "Synthetic reopen" }));
  });

  it("count photos: kept with the count; only people who see that cash can open them; every download is audited", async () => {
    const up = await uploadFile(sup2.auth, { purpose: "cash-count-document", fileName: "count.jpg", bytes: BASE_JPEG }, info);
    // Before it is linked only the uploader can open it.
    await expect(readFile(owner.auth, up.id, info)).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Someone else's upload cannot be attached; the whole count is refused (nothing saved).
    const p6 = await position(custody1, "2026-12-06");
    expect((await err(count(sup1, custody1, "2026-12-06", p6.expected, p6.fingerprint, { attachmentIds: [up.id] }))).messageKey).toBe("cash_close_documents");
    expect(await ownerDb.cashDayClose.count({ where: { organizationId: orgId, accountId: custody1, closeDate: new Date("2026-12-06T00:00:00Z") } })).toBe(0);
    const p = await position(custody2, D2);
    const r = await ok<{ id: string }>(count(sup2, custody2, D2, "0", p.fingerprint, { attachmentIds: [up.id] }));
    const a = await ownerDb.attachment.findUniqueOrThrow({ where: { id: up.id } });
    expect(a).toMatchObject({ ownerType: "cash_day_close", ownerId: r.id });
    expect((await readFile(sup2.auth, up.id, info)).mime).toBe("image/jpeg");
    expect((await readFile(owner.auth, up.id, info)).mime).toBe("image/jpeg");
    await expect(readFile(sup1.auth, up.id, info)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(readFile(other.auth, up.id, info)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await ownerDb.auditLog.count({ where: { organizationId: orgId, action: "file.download", entityId: up.id } })).toBe(2);
    expect((await dayClosesData(owner, { accountId: custody2, status: null })).rows[0]!.documents).toBe(1);
  });

  it("reconciliation: the Rojmel matches the books and cash counts never posted anything", async () => {
    for (const date of [D1, D2, D3, D4]) {
      const checks = await tx((t) => reconciliationChecks(t, orgId, { asOf: date }));
      expect(checks.filter((c) => !c.ok)).toEqual([]);
      expect(checks.map((c) => c.key)).toEqual(expect.arrayContaining(["rojmel_matches_books", "cash_counts_never_post"]));
    }
    expect(await ownerDb.journalEntry.count({ where: { organizationId: orgId, sourceType: "cash_day_close" } })).toBe(0);
  });
});

describe("N9 is a database guarantee, and verify:ledger checks the Rojmel invariants (pre-merge review fix)", () => {
  const D7 = "2026-12-07";
  let countId: string;
  const markReviewed = (t: Parameters<Parameters<typeof tx>[0]>[0]) =>
    t.cashDayClose.update({ where: { id: countId }, data: { status: "REVIEWED", reviewedById: accountant.auth.userId, reviewedAt: new Date() } });

  it("a count, review or reopening can never share a transaction with a new entry or a posting", async () => {
    const p = await position(custody1, D7);
    countId = (await ok<{ id: string }>(count(sup1, custody1, D7, p.expected, p.fingerprint))).id;
    const j0 = await journals();
    const v0 = await vouchers();
    const payload = { voucherDate: D7, amount: "25.00", categoryId: cats.material, siteId: siteA, paymentMode: "CASH", moneyAccountId: office };
    await expect(tx(async (t) => {
      await markReviewed(t);
      await createDraft(t, admin, { intent: "MONEY_OUT", payload, allSites: true, membershipId: null });
    })).rejects.toThrow(/N9/u);
    const draft = await save(owner, "MONEY_OUT", payload, false);
    await expect(tx(async (t) => {
      await markReviewed(t);
      await postVoucher(t, admin, draft.id);
    })).rejects.toThrow(/N9/u);
    // Both transactions rolled back: no entry, no posting, the count still waits for review.
    expect(await journals()).toBe(j0);
    expect(await vouchers()).toBe(v0 + 1);
    expect((await ownerDb.cashDayClose.findUniqueOrThrow({ where: { id: countId } })).status).toBe("SUBMITTED");
    // Reverse order: a transaction that made an entry cannot then write a count.
    await expect(tx(async (t) => {
      await createDraft(t, admin, { intent: "MONEY_OUT", payload, allSites: true, membershipId: null });
      await markReviewed(t);
    })).rejects.toThrow(/N9/u);
    expect(await vouchers()).toBe(v0 + 1);
    // The guard is per transaction: ordinary recording right after works.
    await postAs(owner, draft.id);
    expect(await journals()).toBe(j0 + 1);
  });

  it("the application database role cannot switch the N9 guard off", async () => {
    const payload = { voucherDate: D7, amount: "26.00", categoryId: cats.material, siteId: siteA, paymentMode: "CASH", moneyAccountId: office };
    // Resetting the old transaction setting has no effect: the marks are in a table the app role cannot touch.
    await expect(tx(async (t) => {
      await markReviewed(t);
      await t.$executeRawUnsafe("SELECT set_config('siteledger.cash_count_tx', 'off', true)");
      await createDraft(t, admin, { intent: "MONEY_OUT", payload, allSites: true, membershipId: null });
    })).rejects.toThrow(/N9/u);
    await expect(tx((t) => t.$executeRawUnsafe("DELETE FROM guard_tx"))).rejects.toThrow(/permission denied/u);
    await expect(tx((t) => t.$executeRawUnsafe("INSERT INTO guard_tx (xid, kind) VALUES (pg_current_xact_id(), 'posting')"))).rejects.toThrow(/permission denied/u);
    await expect(tx((t) => t.$executeRawUnsafe("ALTER TABLE voucher DISABLE TRIGGER voucher_no_cash_count"))).rejects.toThrow(/must be owner/u);
    await expect(tx((t) => t.$executeRawUnsafe("SET LOCAL session_replication_role = replica"))).rejects.toThrow(/permission denied/u);
    expect((await ownerDb.cashDayClose.findUniqueOrThrow({ where: { id: countId } })).status).toBe("SUBMITTED");
  });

  it("supervisor cash stays default-deny when approving, recording and reversing", async () => {
    const m = await addMember(orgId, ["accountant"], { totp: true });
    await ownerDb.membershipSite.create({ data: { organizationId: orgId, membershipId: m.membership.id, siteId: siteA } });
    const siteAccountant = await contextFor(orgId, m.user.id, { stepUp: true });
    const D8 = "2026-12-08";
    const held = await spend(owner, D8, "40.00", custody1, siteA, "CASH", false);
    const shared = await spend(owner, D8, "41.00", office, siteA, "CASH", false);
    as(siteAccountant);
    expect((await err(acc.postEntryAction({ id: held.id }))).messageKey).toBe("cash_custody_not_yours");
    expect((await err(acc.approveEntryAction({ id: held.id }))).messageKey).toBe("cash_custody_not_yours");
    // Office cash on their site is theirs to record as before.
    await ok(acc.postEntryAction({ id: shared.id }));
    await postAs(owner, held.id);
    as(siteAccountant);
    expect((await err(acc.reverseEntryAction({ id: held.id, reason: "Synthetic reversal", reversalDate: D8 }))).messageKey).toBe("cash_custody_not_yours");
  });

  it("the verify:ledger invariants pass, compare real counts, and catch a wrong count or a missing N9 guard", async () => {
    const c = new pg.Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
    await c.connect();
    try {
      const all = await ledgerInvariants((q) => c.query(q));
      expect(all.filter((x) => !x.ok)).toEqual([]);
      expect(all.map((x) => x.name)).toEqual(expect.arrayContaining([
        "moves between own accounts touch only cash and bank", "current cash counts state the ledger's cash exactly",
        "cash counts never post (N9 guard in place, no entry from a count)",
      ]));
      // The SQL reads the same fingerprint as the app: this organization's current counts are compared, not skipped.
      const compared = await c.query(`SELECT x.id FROM (${CURRENT_COUNTS_SQL}) x JOIN cash_day_close d ON d.id = x.id WHERE d.organization_id = '${orgId}'`);
      expect(compared.rows.length).toBeGreaterThan(0);

      await c.query("BEGIN");
      try {
        // A count claiming ₹5.00 where the books hold nothing (figures otherwise current) is caught.
        await c.query(`INSERT INTO cash_day_close (id, organization_id, account_id, close_date, status, expected_amount, counted_amount, difference, ledger_fingerprint, submitted_by_id, submitted_at)
          VALUES (gen_random_uuid(), '${orgId}', '${custody2}', '2026-11-30', 'SUBMITTED', 5.00, 5.00, 0, '0|0.00|0.00', '${owner.auth.userId}', now())`);
        const bad = await ledgerInvariants((q) => c.query(q));
        expect(bad.find((x) => x.name.startsWith("current cash counts"))).toMatchObject({ ok: false });
      } finally {
        await c.query("ROLLBACK");
      }
      await c.query("BEGIN");
      try {
        // A move between own accounts that reached a spending account is caught (guards switched off only inside
        // this rolled-back transaction, as the owner).
        const expense = await tx((t) => resolveRole(t, orgId, "MATERIAL_CONSUMED"));
        await c.query("ALTER TABLE journal_line DISABLE TRIGGER USER");
        await c.query(`UPDATE journal_line SET account_id = '${expense}' WHERE id = (SELECT l.id FROM journal_line l JOIN journal_entry e ON e.id = l.entry_id
          WHERE e.intent = 'TRANSFER' AND e.organization_id = '${orgId}' LIMIT 1)`);
        const leak = await ledgerInvariants((q) => c.query(q));
        expect(leak.find((x) => x.name.startsWith("moves between own accounts"))).toMatchObject({ ok: false });
      } finally {
        await c.query("ROLLBACK");
      }
      await c.query("BEGIN");
      try {
        await c.query("ALTER TABLE voucher DISABLE TRIGGER voucher_no_cash_count");
        const off = await ledgerInvariants((q) => c.query(q));
        expect(off.find((x) => x.name.startsWith("cash counts never post"))).toMatchObject({ ok: false });
      } finally {
        await c.query("ROLLBACK");
      }
      expect((await ledgerInvariants((q) => c.query(q))).every((x) => x.ok)).toBe(true);
    } finally {
      await c.end();
    }
  });
});

/**
 * Phase 2 PR 2: cost heads, categories, quick entry v2 and site budgets.
 * SYNTHETIC organizations, people and amounts only. The "CA approval" and policies set here are test fixtures,
 * not decisions for any real business; the real contractor organization is never touched.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { RequestContext } from "@/server/auth/session";

const current: { ctx: RequestContext | null } = { ctx: null };
vi.mock("@/server/auth/session", () => ({ getRequestContext: async () => current.ctx, getCurrentSession: async () => current.ctx?.session ?? null }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": "vitest", "x-request-id": "phase2-categories" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const acc = await import("@/features/accounting/actions");
const cat = await import("@/features/categories/actions");
const bud = await import("@/features/budgets/actions");
const sites = await import("@/features/sites/actions");
const parties = await import("@/features/parties/actions");
const { categoriesData } = await import("@/features/categories/queries");
const { quickEntryData } = await import("@/features/accounting/quick");
const { siteBudgetData } = await import("@/features/budgets/queries");
const { withTenantTx } = await import("@/server/db");
const { AppError } = await import("@/server/authz/errors");
const { createFiscalYear, setPeriodStatus } = await import("@/modules/ledger/service");
const setup = await import("@/modules/setup/service");
const { provisionChart, resolveRole } = await import("@/modules/coa/service");
const { createMoneyAccount } = await import("@/modules/cashbank/service");
const { reverseVoucher } = await import("@/modules/vouchers/service");
const { addMember, contextFor, createOrg, ownerDb } = await import("../support/fixtures");

type Ctx = RequestContext;
let orgId: string;
let admin: { orgId: string; userId: string };
let owner: Ctx;
let owner2: Ctx;
let accountant: Ctx;
let sup: Ctx;
let otherSup: Ctx;
let other: Ctx;
let cash: string;
let bank: string;
let siteA: string;
let siteB: string;
let partyId: string;
const cat_ = { material: "", labour: "", office: "", clientAdvance: "", fuel: "" };
let matHead: string;
let labHead: string;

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
const out = (over: Record<string, unknown> = {}) => ({
  voucherDate: "2026-12-05", amount: "1500.00", categoryId: cat_.material, siteId: siteA, paymentMode: "CASH", moneyAccountId: cash, ...over,
});
const quick = (payload: Record<string, unknown>, o: { finish?: boolean; key?: string; confirm?: boolean; intent?: "MONEY_OUT" | "MONEY_IN" | "TRANSFER" } = {}) =>
  acc.saveQuickEntryAction({ intent: o.intent ?? "MONEY_OUT", payload, clientKey: o.key ?? randomUUID(), finish: o.finish ?? false, confirmDuplicate: o.confirm ?? false });

beforeAll(async () => {
  const made = await createOrg("Phase2 Categories");
  orgId = made.org.id;
  admin = { orgId, userId: made.admin.user.id };
  // Synthetic setup through the services (fixture values, not real policies).
  await tx((t) => setup.saveProfile(t, admin, { legalName: "Phase2 Categories Test Business" }));
  await tx((t) => setup.setLegalStructure(t, admin, "PROPRIETORSHIP"));
  const o = await tx((t) => setup.saveOwner(t, admin, { name: "Test Proprietor", role: "PROPRIETOR" as never, profitSharePct: "" }));
  await tx((t) => setup.confirmOwner(t, admin, o.id));
  await tx((t) => setup.setPolicy(t, admin, "tax.gst.registration", { status: "NONE" }, "2026-04-01"));
  await tx((t) => setup.setPolicy(t, admin, "fy.startMonth", 4, "2026-04-01"));
  await tx((t) => createFiscalYear(t, admin, { startYear: 2026, startMonth: 4 }));
  await tx((t) => provisionChart(t, admin, { includeOptional: [] }));
  bank = (await tx((t) => createMoneyAccount(t, admin, { kind: "BANK", name: "Test Bank", nameGu: null, bankName: "Test Bank Ltd", branch: null, bankKind: "CURRENT", accountLast4: "1234", ifsc: null }))).id;
  cash = await tx((t) => resolveRole(t, orgId, "CASH_DEFAULT"));
  await tx((t) => setup.setPolicy(t, admin, "coa.templateApproval", { templateKey: "PROPRIETORSHIP", templateVersion: "v1", approvedByName: "Test CA (fixture)", approvedOn: "2026-04-01" }, "2026-04-01"));
  await tx((t) => setup.activateAccounting(t, admin));

  owner = await contextFor(orgId, (await addMember(orgId, ["owner"], { allSites: true, totp: true })).user.id);
  owner2 = await contextFor(orgId, (await addMember(orgId, ["owner"], { allSites: true, totp: true })).user.id);
  accountant = await contextFor(orgId, (await addMember(orgId, ["accountant"], { allSites: true, totp: true })).user.id);
  const s1 = await addMember(orgId, ["site_supervisor"]);
  const s2 = await addMember(orgId, ["site_supervisor"]);
  as(owner);
  siteA = (await ok(sites.createSiteAction({ code: "S-A", name: "Synthetic Site A", supervisorMembershipId: s1.membership.id }))).id;
  siteB = (await ok(sites.createSiteAction({ code: "S-B", name: "Synthetic Site B", supervisorMembershipId: s2.membership.id }))).id;
  sup = await contextFor(orgId, s1.user.id);
  otherSup = await contextFor(orgId, s2.user.id);
  partyId = (await ok(parties.createPartyAction({ name: "Synthetic Sand Supplier", kinds: ["SUPPLIER"] })) as { id: string }).id;
  const o2 = await createOrg("Phase2 Categories Other");
  other = await contextFor(o2.org.id, (await addMember(o2.org.id, ["owner"], { allSites: true, totp: true })).user.id);
});

afterAll(async () => {
  current.ctx = null;
  await ownerDb.$disconnect();
});

describe("categories and cost heads", () => {
  it("creates nothing until asked; the starter list adds DRAFT categories mapped through account roles", async () => {
    as(owner);
    expect((await categoriesData(owner, { q: "", direction: "", status: "" })).categories).toEqual([]);
    const r = await ok(cat.addStarterCategoriesAction({ keys: ["material", "labour", "fuel", "office", "client_advance"] }));
    expect(r.created).toEqual(["material", "labour", "fuel", "office", "client_advance"]);
    const d = await categoriesData(owner, { q: "", direction: "", status: "" });
    expect(d.categories.every((c) => c.status === "DRAFT")).toBe(true);
    const by = (n: string) => d.categories.find((c) => c.name === n)!;
    cat_.material = by("Material").id;
    cat_.labour = by("Labour wages").id;
    cat_.fuel = by("Fuel").id;
    cat_.office = by("Office expenses").id;
    cat_.clientAdvance = by("Advance from client").id;
    // Mapped through the role map, never a code.
    expect(by("Material").accountId).toBe(await tx((t) => resolveRole(t, orgId, "MATERIAL_CONSUMED")));
    expect(by("Advance from client").accountId).toBe(await tx((t) => resolveRole(t, orgId, "CLIENT_ADVANCE")));
    expect(by("Advance from client").direction).toBe("IN");
    matHead = d.costHeads.find((h) => h.code === "MAT")!.id;
    labHead = d.costHeads.find((h) => h.code === "LAB")!.id;
    expect(by("Material").costHeadId).toBe(matHead);
    // Running it again adds nothing twice.
    const again = await ok(cat.addStarterCategoriesAction({ keys: ["material"] }));
    expect(again).toEqual({ created: [], skipped: [{ key: "material", reason: "category_name_taken" }] });
  });

  it("keeps transfers, owner money and contract revenue out of categories", async () => {
    as(owner);
    const revenue = await tx((t) => resolveRole(t, orgId, "CONTRACT_REVENUE"));
    const expense = await tx((t) => resolveRole(t, orgId, "SITE_MISC"));
    const capital = (await ownerDb.account.findFirst({ where: { organizationId: orgId, groupKey: "owner_funding", isGroup: false } }))!.id;
    const base = { name: `Bad ${randomUUID().slice(0, 4)}`, direction: "OUT" as const, requiresSite: false, restricted: false };
    expect((await err(cat.saveCategoryAction({ ...base, accountId: cash }))).messageKey).toBe("category_not_money_account");
    expect((await err(cat.saveCategoryAction({ ...base, accountId: capital }))).messageKey).toBe("category_not_owner_funding");
    expect((await err(cat.saveCategoryAction({ ...base, direction: "IN", accountId: revenue }))).messageKey).toBe("category_revenue_through_bills");
    expect((await err(cat.saveCategoryAction({ ...base, direction: "IN", accountId: expense }))).messageKey).toBe("category_in_not_expense");
    const advance = await tx((t) => resolveRole(t, orgId, "CLIENT_ADVANCE"));
    expect((await err(cat.saveCategoryAction({ ...base, direction: "IN", accountId: advance, costHeadId: matHead }))).messageKey).toBe("category_cost_head_expense_only");
    // Another organization's account is not usable either.
    as(other);
    expect((await err(cat.saveCategoryAction({ ...base, accountId: expense }))).messageKey).toBe("ledger_account_unusable");
  });

  it("only category.approve approves a mapping; a changed mapping returns to draft (also enforced by the database)", async () => {
    as(accountant);
    expect((await err(cat.approveCategoryAction({ id: cat_.material }))).code).toBe("FORBIDDEN");
    as(owner);
    for (const id of Object.values(cat_)) await ok(cat.approveCategoryAction({ id }));
    const fuel = (await categoriesData(owner, { q: "", direction: "", status: "" })).categories.find((c) => c.id === cat_.fuel)!;
    expect(fuel.status).toBe("APPROVED");
    const misc = await tx((t) => resolveRole(t, orgId, "SITE_MISC"));
    // The database refuses an approved category whose mapping changes in place.
    await expect(tx((t) => t.entryCategory.update({ where: { id: cat_.fuel }, data: { accountId: misc } }))).rejects.toThrow();
    as(accountant);
    const saved = await ok(cat.saveCategoryAction({ id: fuel.id, version: fuel.version, name: fuel.name, nameGu: fuel.nameGu, direction: "OUT", accountId: misc, costHeadId: fuel.costHeadId, requiresSite: true, restricted: false }));
    expect(saved.status).toBe("DRAFT");
    const audit = await ownerDb.auditLog.findFirst({ where: { organizationId: orgId, action: "category.update", entityId: fuel.id }, orderBy: { seq: "desc" } });
    expect(JSON.stringify(audit?.after)).toContain(misc);
  });

  it("orders categories within a kind and turns them off instead of deleting", async () => {
    as(owner);
    const before = (await categoriesData(owner, { q: "", direction: "OUT", status: "" })).categories.map((c) => c.id);
    await ok(cat.moveCategoryAction({ id: before[1]!, to: "up" }));
    const after = (await categoriesData(owner, { q: "", direction: "OUT", status: "" })).categories.map((c) => c.id);
    expect(after.slice(0, 2)).toEqual([before[1], before[0]]);
    await expect(tx((t) => t.entryCategory.delete({ where: { id: cat_.fuel } }))).rejects.toThrow();
    await ok(cat.setCategoryActiveAction({ id: cat_.fuel, active: false }));
    as(sup);
    expect((await err(quick(out({ categoryId: cat_.fuel })))).messageKey).toBe("category_inactive");
  });
});

describe("quick entry v2", () => {
  it("a supervisor prepares an entry for their own site: category → account, party, payment mode and site are kept", async () => {
    as(sup);
    // No voucher.post and no approval policy: a supervisor cannot record; the whole save is refused, nothing is kept.
    const before = await ownerDb.voucher.count({ where: { organizationId: orgId } });
    expect((await err(quick(out({ partyId }), { finish: true }))).code).toBe("FORBIDDEN");
    expect(await ownerDb.voucher.count({ where: { organizationId: orgId } })).toBe(before);
    // Saved as a draft, it waits for the office.
    const r = await ok(quick(out({ partyId, narration: "Synthetic sand" })));
    expect(r.status).toBe("DRAFT");
    const v = await ownerDb.voucher.findUniqueOrThrow({ where: { id: r.id! }, include: { lines: { orderBy: { lineNo: "asc" } } } });
    const material = await tx((t) => resolveRole(t, orgId, "MATERIAL_CONSUMED"));
    expect(v).toMatchObject({ categoryId: cat_.material, partyId, paymentMode: "CASH", siteId: siteA, intent: "MONEY_OUT" });
    expect(v.lines.map((l) => [l.accountId, l.debit.toString(), l.credit.toString(), l.siteId])).toEqual([
      [material, "1500", "0", siteA], [cash, "0", "1500", null],
    ]);
    const data = await quickEntryData(sup);
    expect(data.categories.some((c) => c.id === cat_.office)).toBe(false); // office-only category hidden
    expect(data.defaults.siteId).toBe(siteA);
    expect(data.recent[0]?.id).toBe(r.id);
  });

  it("site-limited users cannot use another site, office-only categories, or another site's entries", async () => {
    as(sup);
    expect((await err(quick(out({ siteId: siteB })))).code).toBe("FORBIDDEN");
    expect((await err(quick(out({ categoryId: cat_.office, siteId: null })))).messageKey).toBe("category_unusable");
    as(otherSup);
    const mine = await ok(quick(out({ siteId: siteB, amount: "77.00" })));
    as(sup);
    expect((await err(acc.submitEntryAction({ id: mine.id! }))).code).toBe("NOT_FOUND");
    expect((await quickEntryData(sup)).recent.some((x) => x.id === mine.id)).toBe(false);
  });

  it("checks the site rule, the payment mode and the category's kind", async () => {
    as(owner);
    expect((await err(quick(out({ siteId: null })))).messageKey).toBe("category_needs_site");
    expect((await err(quick(out({ paymentMode: "UPI" })))).messageKey).toBe("payment_mode_account_mismatch");
    expect((await err(quick(out({ categoryId: cat_.clientAdvance })))).messageKey).toBe("category_wrong_direction");
    expect((await err(quick(out({ categoryId: null })))).code).toBe("VALIDATION");
  });

  it("records with an approved category and the lines reconcile to the category's account and cost head", async () => {
    as(owner);
    const r = await ok(quick(out({ amount: "2500.00", voucherDate: "2026-12-06", paymentMode: "BANK", moneyAccountId: bank }), { finish: true }));
    expect(r.status).toBe("POSTED");
    const v = await ownerDb.voucher.findUniqueOrThrow({ where: { id: r.id! } });
    const lines = await ownerDb.journalLine.findMany({ where: { entryId: v.journalEntryId! }, include: { account: true }, orderBy: { lineNo: "asc" } });
    const material = await tx((t) => resolveRole(t, orgId, "MATERIAL_CONSUMED"));
    expect(lines.map((l) => [l.accountId, l.debit.toString(), l.credit.toString(), l.siteId])).toEqual([[material, "2500", "0", siteA], [bank, "0", "2500", null]]);
    // The site appears only on the profit-and-loss line.
    expect(lines.filter((l) => l.siteId).every((l) => l.account.accountClass === "EXPENSE")).toBe(true);
  });

  it("a client advance keeps the site on the entry but not on the advance line (not revenue, not spending)", async () => {
    as(owner);
    const r = await ok(quick({ voucherDate: "2026-12-06", amount: "50000.00", categoryId: cat_.clientAdvance, siteId: siteA, paymentMode: "BANK", moneyAccountId: bank }, { intent: "MONEY_IN", finish: true }));
    expect(r.status).toBe("POSTED");
    const v = await ownerDb.voucher.findUniqueOrThrow({ where: { id: r.id! } });
    expect(v.siteId).toBe(siteA);
    const lines = await ownerDb.journalLine.findMany({ where: { entryId: v.journalEntryId! }, include: { account: true } });
    expect(lines.every((l) => l.siteId === null)).toBe(true);
    expect(lines.find((l) => l.credit.toString() !== "0")?.account.accountClass).toBe("LIABILITY");
  });

  it("a draft category can be saved as a draft but never recorded", async () => {
    as(owner);
    // Fuel went back to draft when its mapping changed; turn it on again.
    await ok(cat.setCategoryActiveAction({ id: cat_.fuel, active: true }));
    const before = await ownerDb.voucher.count({ where: { organizationId: orgId } });
    expect((await err(quick(out({ categoryId: cat_.fuel, amount: "10.00" }), { finish: true }))).messageKey).toBe("category_not_approved");
    expect(await ownerDb.voucher.count({ where: { organizationId: orgId } })).toBe(before);
    const d = await ok(quick(out({ categoryId: cat_.fuel, amount: "10.00" })));
    expect(d.status).toBe("DRAFT");
    expect((await err(acc.postEntryAction({ id: d.id! }))).messageKey).toBe("category_not_approved");
  });

  it("warns about a possible duplicate and saves it only when confirmed", async () => {
    as(owner);
    const p = out({ amount: "999.00", voucherDate: "2026-12-07", partyId });
    await ok(quick(p));
    const before = await ownerDb.voucher.count({ where: { organizationId: orgId } });
    const warn = await ok(quick(p));
    expect(warn.status).toBe("POSSIBLE_DUPLICATE");
    expect(warn.matches.length).toBe(1);
    expect(await ownerDb.voucher.count({ where: { organizationId: orgId } })).toBe(before);
    expect((await ok(quick(p, { confirm: true }))).status).toBe("DRAFT");
    // A different party or date is not a duplicate.
    expect((await ok(quick({ ...p, partyId: null }))).status).toBe("DRAFT");
  });

  it("the same key submitted twice at the same moment creates one entry", async () => {
    as(owner);
    const key = randomUUID();
    const p = out({ amount: "123.45", voucherDate: "2026-12-08" });
    const [a, b] = await Promise.all([quick(p, { key }), quick(p, { key })]);
    if (!a.ok || !b.ok) throw new Error(`expected both ok: ${JSON.stringify([a, b])}`);
    expect(a.data.id).toBe(b.data.id);
    expect(await ownerDb.voucher.count({ where: { organizationId: orgId, clientKey: key } })).toBe(1);
  });

  it("repeating an entry makes a fresh draft with its own key; no approval is carried over", async () => {
    as(owner);
    await withTenantTx({ orgId, userId: admin.userId }, (t) => setup.setPolicy(t, admin, "approval.vouchers", { required: true }, "2026-04-01"));
    try {
      const src = await ok(quick(out({ amount: "700.00", voucherDate: "2026-12-04" }), { finish: true }));
      expect(src.status).toBe("PENDING_APPROVAL");
      as(owner2);
      await ok(acc.approveEntryAction({ id: src.id! }));
      await ok(acc.postEntryAction({ id: src.id! }));
      as(owner);
      const data = await quickEntryData(owner, { repeatId: src.id! });
      expect(data.repeat?.payload).toMatchObject({ categoryId: cat_.material, siteId: siteA, amount: "700.00" });
      const rep = await ok(quick({ ...data.repeat!.payload, voucherDate: "2026-12-09", repeatOfId: src.id }, { finish: true }));
      expect(rep.status).toBe("PENDING_APPROVAL");
      const v = await ownerDb.voucher.findUniqueOrThrow({ where: { id: rep.id! } });
      expect(v).toMatchObject({ repeatOfId: src.id, approvedById: null, journalEntryId: null });
      expect(v.clientKey).not.toBe((await ownerDb.voucher.findUniqueOrThrow({ where: { id: src.id! } })).clientKey);
      // Someone outside the source entry's sites cannot repeat it.
      as(otherSup);
      expect((await err(quick({ ...out({ siteId: siteB }), repeatOfId: src.id }))).code).toBe("NOT_FOUND");
      expect((await quickEntryData(otherSup, { repeatId: src.id! })).repeat).toBeNull();
    } finally {
      await withTenantTx({ orgId, userId: admin.userId }, (t) => setup.setPolicy(t, admin, "approval.vouchers", { required: false }, "2026-04-01"));
    }
  });

  it("a locked month refuses quick entries and nothing is saved", async () => {
    const nov = await ownerDb.accountingPeriod.findFirstOrThrow({ where: { organizationId: orgId, startDate: new Date("2026-11-01T00:00:00.000Z") } });
    await tx((t) => setPeriodStatus(t, admin, { periodId: nov.id, status: "LOCKED", reason: "fixture lock" }));
    try {
      as(owner);
      const before = await ownerDb.voucher.count({ where: { organizationId: orgId } });
      const e = await err(quick(out({ voucherDate: "2026-11-20", amount: "55.00" }), { finish: true }));
      expect(e.code).toBe("CONFLICT");
      expect(await ownerDb.voucher.count({ where: { organizationId: orgId } })).toBe(before);
    } finally {
      await tx((t) => setPeriodStatus(t, admin, { periodId: nov.id, status: "OPEN", reason: "fixture unlock" }));
    }
  });

  it("a category used by recorded entries keeps its mapping", async () => {
    as(owner);
    const m = (await categoriesData(owner, { q: "", direction: "", status: "" })).categories.find((c) => c.id === cat_.material)!;
    const misc = await tx((t) => resolveRole(t, orgId, "SITE_MISC"));
    const e = await err(cat.saveCategoryAction({ id: m.id, version: m.version, name: m.name, nameGu: m.nameGu, direction: "OUT", accountId: misc, costHeadId: m.costHeadId, requiresSite: true, restricted: false }));
    expect(e.messageKey).toBe("category_mapping_locked");
    // Database trigger too, even for a draft status.
    await expect(tx((t) => t.entryCategory.update({ where: { id: m.id }, data: { accountId: misc, status: "DRAFT", approvedById: null, approvedAt: null } }))).rejects.toThrow();
    // Name and order may still change.
    expect((await ok(cat.saveCategoryAction({ id: m.id, version: m.version, name: "Material (site)", nameGu: m.nameGu, direction: "OUT", accountId: m.accountId, costHeadId: m.costHeadId, requiresSite: true, restricted: false }))).status).toBe("APPROVED");
  });
});

describe("site budgets", () => {
  let original: string;

  it("is prepared by one person and approved by another; nobody approves their own", async () => {
    as(accountant);
    original = (await ok(bud.saveBudgetDraftAction({ siteId: siteA, effectiveFrom: "2026-04-01", lines: [{ costHeadId: matHead, amount: "10000.00" }, { costHeadId: labHead, amount: "5000" }] }))).id;
    expect((await err(bud.saveBudgetDraftAction({ siteId: siteA, effectiveFrom: "2026-04-01", lines: [{ costHeadId: matHead, amount: "1" }] }))).messageKey).toBe("budget_open_revision_exists");
    await ok(bud.submitBudgetAction({ id: original }));
    expect((await err(bud.decideBudgetAction({ id: original, approve: true }))).code).toBe("FORBIDDEN");
    as(owner);
    expect((await err(bud.decideBudgetAction({ id: original, approve: false }))).messageKey).toBe("budget_reject_reason");
    await ok(bud.decideBudgetAction({ id: original, approve: true }));
    const r = await ownerDb.siteBudgetRevision.findUniqueOrThrow({ where: { id: original } });
    expect(r).toMatchObject({ status: "APPROVED", revisionNo: 1 });
    expect(r.totalAmount.toString()).toBe("15000");
    // Self-approval: an owner who prepares a change cannot approve it.
    const draft = (await ok(bud.saveBudgetDraftAction({ siteId: siteB, effectiveFrom: "2026-04-01", lines: [{ costHeadId: matHead, amount: "100" }] }))).id;
    await ok(bud.submitBudgetAction({ id: draft }));
    expect((await err(bud.decideBudgetAction({ id: draft, approve: true }))).messageKey).toBe("budget_self_approval");
    // The database refuses it too.
    await expect(tx((t) => t.siteBudgetRevision.update({ where: { id: draft }, data: { status: "APPROVED", decidedById: owner.auth.userId, decidedAt: new Date() } }))).rejects.toThrow();
  });

  it("decided revisions and their lines are frozen; a change is a new revision with a reason and a date", async () => {
    await expect(tx((t) => t.siteBudgetRevision.update({ where: { id: original }, data: { reason: "edit history" } }))).rejects.toThrow();
    await expect(tx((t) => t.siteBudgetLine.updateMany({ where: { revisionId: original }, data: { amount: "1" } }))).rejects.toThrow();
    await expect(tx((t) => t.siteBudgetRevision.delete({ where: { id: original } }))).rejects.toThrow();
    as(accountant);
    expect((await err(bud.saveBudgetDraftAction({ siteId: siteA, effectiveFrom: "2026-10-01", lines: [{ costHeadId: matHead, amount: "12000" }] }))).messageKey).toBe("budget_reason_required");
    const rev = (await ok(bud.saveBudgetDraftAction({ siteId: siteA, effectiveFrom: "2026-10-01", reason: "Extra floor (synthetic)", lines: [{ costHeadId: matHead, amount: "12000" }, { costHeadId: labHead, amount: "5000" }] }))).id;
    await ok(bud.submitBudgetAction({ id: rev }));
    await ok(bud.withdrawBudgetAction({ id: rev }));
    await ok(bud.submitBudgetAction({ id: rev }));
    as(owner);
    await ok(bud.decideBudgetAction({ id: rev, approve: true }));
    const data = await siteBudgetData(owner, siteA);
    expect(data.current).toMatchObject({ revisionNo: 2, total: "17000.00" });
    expect(data.revisions.map((r) => [r.revisionNo, r.status])).toEqual([[2, "APPROVED"], [1, "APPROVED"]]);
    as(accountant);
    expect((await err(bud.saveBudgetDraftAction({ siteId: siteA, effectiveFrom: "2026-09-01", reason: "Back-dated", lines: [{ costHeadId: matHead, amount: "1" }] }))).messageKey).toBe("budget_effective_order");
  });

  it("spending comes from recorded entries; warnings appear only after the owner sets the levels", async () => {
    const data = await siteBudgetData(owner, siteA);
    const mat = data.current!.rows.find((r) => r.costHeadId === matHead)!;
    // Recorded on site A with the material category: 2,500 + 700 (repeat source). Drafts do not count.
    expect(mat.spent).toBe("3200.00");
    expect(mat.level).toBe("NONE");
    expect(data.levels).toBeNull();
    as(accountant);
    expect((await err(bud.setBudgetThresholdsAction({ warnPct: 80, overPct: 100 }))).code).toBe("FORBIDDEN");
    as(owner);
    expect((await err(bud.setBudgetThresholdsAction({ warnPct: 90, overPct: 50 }))).code).toBe("VALIDATION");
    await ok(bud.setBudgetThresholdsAction({ warnPct: 25, overPct: 100 }));
    const after = await siteBudgetData(owner, siteA);
    expect(after.current!.rows.find((r) => r.costHeadId === matHead)!.level).toBe("WARN");
    expect(after.current!.rows.find((r) => r.costHeadId === labHead)!.level).toBe("OK");
    // A reversal nets out of spending.
    const posted = await ownerDb.voucher.findFirstOrThrow({ where: { organizationId: orgId, status: "POSTED", categoryId: cat_.material, totalAmount: "2500" } });
    await withTenantTx({ orgId, userId: owner.auth.userId }, (t) => reverseVoucher(t, { orgId, userId: owner.auth.userId }, { id: posted.id, reason: "fixture undo", reversalDate: "2026-12-09" }));
    expect((await siteBudgetData(owner, siteA)).current!.rows.find((r) => r.costHeadId === matHead)!.spent).toBe("700.00");
  });

  it("budgets are hidden from people without budget.read and from other organizations", async () => {
    await expect(siteBudgetData(sup, siteA)).rejects.toSatisfy((e: unknown) => e instanceof AppError && e.code === "NOT_FOUND");
    as(other);
    expect((await err(bud.submitBudgetAction({ id: original }))).code).toBe("NOT_FOUND");
    expect((await err(bud.saveBudgetDraftAction({ siteId: siteA, effectiveFrom: "2026-12-01", reason: "x", lines: [{ costHeadId: matHead, amount: "1" }] }))).code).toBe("NOT_FOUND");
  });
});

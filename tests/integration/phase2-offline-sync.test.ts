/**
 * Phase 2 Package 5 (P2-M10, ADR-0035, ADR-0041): offline entry sync on the server.
 * SYNTHETIC organizations, people, sites, categories and amounts only; the real contractor organization is never touched.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { RequestContext } from "@/server/auth/session";
import { BASE_JPEG } from "../support/images";

const current: { ctx: RequestContext | null } = { ctx: null };
vi.mock("@/server/auth/session", () => ({ getRequestContext: async () => current.ctx, getCurrentSession: async () => current.ctx?.session ?? null }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": "vitest", "x-request-id": "phase2-offline" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const off = await import("@/features/offline/actions");
const route = await import("@/app/api/offline/sync/route");
const cat = await import("@/features/categories/actions");
const sites = await import("@/features/sites/actions");
const biz = await import("@/features/business/actions");
const acc = await import("@/features/accounting/actions");
const cashActions = await import("@/features/cash/actions");
const { categoriesData } = await import("@/features/categories/queries");
const { uploadFile } = await import("@/server/files/service");
const { withTenantTx } = await import("@/server/db");
const { env } = await import("@/server/env");
const { createFiscalYear, setPeriodStatus } = await import("@/modules/ledger/service");
const { submissionFingerprint } = await import("@/modules/offline/service");
const setup = await import("@/modules/setup/service");
const { provisionChart, resolveRole } = await import("@/modules/coa/service");
const { addMember, contextFor, createOrg, info, ownerDb } = await import("../support/fixtures");

type Ctx = RequestContext;
let orgId: string;
let admin: { orgId: string; userId: string };
let owner: Ctx;
let sup: Ctx;
let otherSup: Ctx;
let viewer: Ctx;
let other: Ctx;
let cash: string;
let siteA: string;
let siteB: string;
let material = "";

const as = (c: Ctx | null) => { current.ctx = c; };
const tx = <T>(fn: Parameters<typeof withTenantTx<T>>[1]) => withTenantTx({ orgId, userId: admin.userId }, fn);
async function ok<T>(p: Promise<{ ok: boolean; data?: unknown; error?: unknown }>): Promise<T> {
  const r = await p;
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r)}`);
  return r.data as T;
}
async function err(p: Promise<{ ok: boolean; error?: { code: string; messageKey?: string } }>) {
  const r = await p;
  expect(r.ok).toBe(false);
  return r.error!;
}
type Synced = { status: "SYNCED"; id: string; voucherStatus: string; replay: boolean };
const payload = (over: Record<string, unknown> = {}) => ({
  voucherDate: "2026-12-05", amount: "1234.00", categoryId: material, siteId: siteA, partyId: null, paymentMode: "CASH", moneyAccountId: cash, narration: "Synthetic offline entry", repeatOfId: null, ...over,
});
const send = (c: Ctx, o: { clientKey?: string; payload?: Record<string, unknown>; attachmentIds?: string[]; confirmDuplicate?: boolean; owner?: { userId: string; orgId: string }; extra?: Record<string, unknown> } = {}) =>
  off.syncOfflineEntryAction({
    clientKey: o.clientKey ?? randomUUID(), intent: "MONEY_OUT", payload: o.payload ?? payload(), attachmentIds: o.attachmentIds ?? [],
    owner: o.owner ?? { userId: c.auth.userId, orgId: c.auth.orgId }, confirmDuplicate: o.confirmDuplicate ?? true, ...(o.extra ?? {}),
  });
const journalCount = () => ownerDb.journalEntry.count({ where: { organizationId: orgId } });
const byKey = (k: string) => ownerDb.voucher.findMany({ where: { organizationId: orgId, clientKey: k } });

beforeAll(async () => {
  const made = await createOrg("Phase2 Offline");
  orgId = made.org.id;
  admin = { orgId, userId: made.admin.user.id };
  await tx((t) => setup.saveProfile(t, admin, { legalName: "Phase2 Offline Test Business" }));
  await tx((t) => setup.setLegalStructure(t, admin, "PROPRIETORSHIP"));
  const o = await tx((t) => setup.saveOwner(t, admin, { name: "Test Proprietor", role: "PROPRIETOR" as never, profitSharePct: "" }));
  await tx((t) => setup.confirmOwner(t, admin, o.id));
  await tx((t) => setup.setPolicy(t, admin, "tax.gst.registration", { status: "NONE" }, "2026-04-01"));
  await tx((t) => setup.setPolicy(t, admin, "fy.startMonth", 4, "2026-04-01"));
  await tx((t) => createFiscalYear(t, admin, { startYear: 2026, startMonth: 4 }));
  await tx((t) => provisionChart(t, admin, { includeOptional: [] }));
  cash = await tx((t) => resolveRole(t, orgId, "CASH_DEFAULT"));
  await tx((t) => setup.setPolicy(t, admin, "coa.templateApproval", { templateKey: "PROPRIETORSHIP", templateVersion: "v1", approvedByName: "Test CA (fixture)", approvedOn: "2026-04-01" }, "2026-04-01"));
  await tx((t) => setup.activateAccounting(t, admin));

  owner = await contextFor(orgId, (await addMember(orgId, ["owner"], { allSites: true, totp: true })).user.id);
  viewer = await contextFor(orgId, (await addMember(orgId, ["read_only"], { allSites: true })).user.id);
  const s1 = await addMember(orgId, ["site_supervisor"]);
  const s2 = await addMember(orgId, ["site_supervisor"]);
  as(owner);
  siteA = (await ok<{ id: string }>(sites.createSiteAction({ code: "OFF-A", name: "Synthetic Offline Site A", supervisorMembershipId: s1.membership.id }))).id;
  siteB = (await ok<{ id: string }>(sites.createSiteAction({ code: "OFF-B", name: "Synthetic Offline Site B", supervisorMembershipId: s2.membership.id }))).id;
  sup = await contextFor(orgId, s1.user.id);
  otherSup = await contextFor(orgId, s2.user.id);
  await ok(cat.addStarterCategoriesAction({ keys: ["material"] }));
  material = (await categoriesData(owner, { q: "", direction: "", status: "" })).categories.find((c) => c.name === "Material")!.id;
  await ok(cat.approveCategoryAction({ id: material }));
  const o2 = await createOrg("Phase2 Offline Other");
  other = await contextFor(o2.org.id, (await addMember(o2.org.id, ["owner"], { allSites: true, totp: true })).user.id);
});

afterAll(async () => {
  current.ctx = null;
  await ownerDb.$disconnect();
});

describe("offline sync makes drafts exactly once (ADR-0041)", () => {
  it("a queued entry becomes a draft — never approved or posted — and a resend after a lost answer returns the same draft", async () => {
    const journals = await journalCount();
    as(sup);
    const key = randomUUID();
    // A tampered request asking to record it is still only a draft (unknown fields are dropped by the schema).
    const first = await ok<Synced>(send(sup, { clientKey: key, extra: { finish: true } }));
    expect(first).toMatchObject({ status: "SYNCED", voucherStatus: "DRAFT", replay: false });
    // The answer was lost; the device sends the same id again (also after a restart or a crash mid-sync).
    const again = await ok<Synced>(send(sup, { clientKey: key }));
    expect(again).toMatchObject({ status: "SYNCED", id: first.id, voucherStatus: "DRAFT", replay: true });
    const third = await ok<Synced>(send(sup, { clientKey: key }));
    expect(third.id).toBe(first.id);
    const rows = await byKey(key);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "DRAFT", createdById: sup.auth.userId, siteId: siteA, intent: "MONEY_OUT" });
    expect(rows[0]!.voucherDate.toISOString().slice(0, 10)).toBe("2026-12-05");
    expect(rows[0]!.clientFingerprint).toBe(submissionFingerprint({ intent: "MONEY_OUT", payload: payload(), attachmentIds: [] }));
    expect(await journalCount()).toBe(journals);
    expect(await ownerDb.auditLog.count({ where: { organizationId: orgId, entity: "voucher", entityId: first.id, action: "voucher.create" } })).toBe(1);
  });

  it("two tabs sending the same id at once make one draft", async () => {
    as(sup);
    const key = randomUUID();
    const [a, b, c] = await Promise.all([send(sup, { clientKey: key }), send(sup, { clientKey: key }), send(sup, { clientKey: key })]);
    const ids = [a, b, c].map((r) => (r.ok ? (r.data as Synced).id : null));
    expect(new Set(ids).size).toBe(1);
    expect(ids[0]).not.toBeNull();
    expect(await byKey(key)).toHaveLength(1);
  });

  it("the same id with different contents is refused; another person's id is never answered with their entry", async () => {
    as(sup);
    const key = randomUUID();
    await ok(send(sup, { clientKey: key }));
    expect((await err(send(sup, { clientKey: key, payload: payload({ amount: "9999.00" }) }))).messageKey).toBe("voucher_key_conflict");
    expect((await err(send(sup, { clientKey: key, payload: payload({ voucherDate: "2026-12-06" }) }))).messageKey).toBe("voucher_key_conflict");
    as(owner);
    expect((await err(send(owner, { clientKey: key }))).messageKey).toBe("voucher_key_conflict");
    expect(await byKey(key)).toHaveLength(1);
  });

  it("a queued item belongs to the person and organization that saved it", async () => {
    as(sup);
    const mismatch = await err(send(sup, { owner: { userId: owner.auth.userId, orgId } }));
    expect(mismatch).toMatchObject({ code: "FORBIDDEN", messageKey: "offline_owner_mismatch" });
    expect((await err(send(sup, { owner: { userId: sup.auth.userId, orgId: other.auth.orgId } }))).messageKey).toBe("offline_owner_mismatch");
    // Another organization's person with this organization's ids: still their own organization (RLS), never this one's.
    as(other);
    const key = randomUUID();
    const r = await send(other, { clientKey: key });
    expect(r.ok).toBe(false);
    expect(await byKey(key)).toHaveLength(0);
  });
});

describe("the office checks everything again at send time (ADR-0041)", () => {
  it("site access and permission are checked now, not when the entry was saved", async () => {
    as(sup);
    const key = randomUUID();
    expect((await err(send(sup, { clientKey: key, payload: payload({ siteId: siteB }) }))).code).toBe("FORBIDDEN");
    as(viewer);
    expect((await err(send(viewer, { clientKey: key }))).code).toBe("FORBIDDEN");
    expect(await byKey(key)).toHaveLength(0);
  });

  it("a closed month or a date without a financial year is refused with its reason; the date is never changed", async () => {
    const period = await ownerDb.accountingPeriod.findFirstOrThrow({ where: { organizationId: orgId, startDate: { lte: new Date("2026-11-10T00:00:00Z") }, endDate: { gte: new Date("2026-11-10T00:00:00Z") } } });
    await tx((t) => setPeriodStatus(t, admin, { periodId: period.id, status: "LOCKED", reason: "Synthetic lock for offline test" }));
    try {
      as(sup);
      const key = randomUUID();
      expect((await err(send(sup, { clientKey: key, payload: payload({ voucherDate: "2026-11-10" }) }))).messageKey).toBe("ledger_period_locked");
      expect(await byKey(key)).toHaveLength(0);
      expect((await err(send(sup, { clientKey: key, payload: payload({ voucherDate: "2031-01-10" }) }))).messageKey).toBe("ledger_no_period");
      expect(await byKey(key)).toHaveLength(0);
    } finally {
      await tx((t) => setPeriodStatus(t, admin, { periodId: period.id, status: "OPEN", reason: "Synthetic reopen for offline test" }));
    }
  });

  it("an account switched off since the entry was saved is refused, not swapped for another", async () => {
    as(owner);
    const bank = (await ok<{ id: string }>(biz.createMoneyAccountAction({ kind: "BANK", name: "Synthetic Offline Bank", nameGu: "", bankName: "Synthetic Bank", branch: "", bankKind: "CURRENT", accountLast4: "", ifsc: "" }))).id;
    await ok(acc.setAccountStatusAction({ id: bank, active: false }));
    const key = randomUUID();
    const r = await send(owner, { clientKey: key, payload: payload({ paymentMode: "BANK", moneyAccountId: bank, amount: "77.00" }) });
    expect(r.ok).toBe(false);
    expect(await byKey(key)).toHaveLength(0);
  });

  it("supervisor cash: only its holder can spend from it, also offline", async () => {
    as(owner);
    await ok(cashActions.setCustodyPolicyAction({ enabled: true }));
    const custody = (await ok<{ id: string }>(cashActions.createCustodyAccountAction({ membershipId: sup.auth.membershipId, name: "Synthetic cash with S1" }))).id;
    as(otherSup);
    const key = randomUUID();
    const refused = await send(otherSup, { clientKey: key, payload: payload({ siteId: siteB, moneyAccountId: custody, amount: "55.00" }) });
    expect(refused.ok).toBe(false);
    expect(await byKey(key)).toHaveLength(0);
    as(sup);
    const mine = await ok<Synced>(send(sup, { payload: payload({ moneyAccountId: custody, amount: "56.00" }) }));
    expect(mine.voucherStatus).toBe("DRAFT");
  });

  it("a possible duplicate comes back for review and is saved only when the person confirms", async () => {
    as(sup);
    const p = payload({ amount: "4321.00", voucherDate: "2026-12-07" });
    const first = await ok<Synced>(send(sup, { payload: p }));
    const key = randomUUID();
    const review = await ok<{ status: string; matches: { id: string }[] }>(send(sup, { clientKey: key, payload: p, confirmDuplicate: false }));
    expect(review.status).toBe("POSSIBLE_DUPLICATE");
    expect(review.matches.map((m) => m.id)).toContain(first.id);
    expect(await byKey(key)).toHaveLength(0);
    const saved = await ok<Synced>(send(sup, { clientKey: key, payload: p, confirmDuplicate: true }));
    expect(saved).toMatchObject({ status: "SYNCED", replay: false, voucherStatus: "DRAFT" });
  });
});

describe("bill photos sent from the queue (ADR-0041)", () => {
  it("a repeated upload with the same upload id returns the same file, and the entry links it once", async () => {
    as(sup);
    const uploadKey = randomUUID();
    const a = await uploadFile(sup.auth, { purpose: "entry-document", fileName: "bill.jpg", bytes: BASE_JPEG, clientKey: uploadKey }, info);
    const b = await uploadFile(sup.auth, { purpose: "entry-document", fileName: "bill.jpg", bytes: BASE_JPEG, clientKey: uploadKey }, info);
    expect(b.id).toBe(a.id);
    expect(await ownerDb.attachment.count({ where: { organizationId: orgId, clientKey: uploadKey } })).toBe(1);
    // Someone else cannot claim this upload id.
    await expect(uploadFile(otherSup.auth, { purpose: "entry-document", fileName: "bill.jpg", bytes: BASE_JPEG, clientKey: uploadKey }, info)).rejects.toMatchObject({ code: "CONFLICT", messageKey: "files.keyConflict" });

    const key = randomUUID();
    const p = payload({ amount: "888.00" });
    const first = await ok<Synced>(send(sup, { clientKey: key, payload: p, attachmentIds: [a.id] }));
    const replay = await ok<Synced>(send(sup, { clientKey: key, payload: p, attachmentIds: [a.id] }));
    expect(replay.id).toBe(first.id);
    const file = await ownerDb.attachment.findUniqueOrThrow({ where: { id: a.id } });
    expect(file).toMatchObject({ ownerType: "voucher", ownerId: first.id });
    expect(await ownerDb.auditLog.count({ where: { organizationId: orgId, action: "voucher.attach", entityId: first.id } })).toBe(1);
    // The same id with a different set of photos is a different submission.
    expect((await err(send(sup, { clientKey: key, payload: p, attachmentIds: [] }))).messageKey).toBe("voucher_key_conflict");
  });

  it("another person's uploaded photo cannot be attached", async () => {
    as(otherSup);
    const theirs = await uploadFile(otherSup.auth, { purpose: "entry-document", fileName: "bill.jpg", bytes: BASE_JPEG, clientKey: randomUUID() }, info);
    as(sup);
    const key = randomUUID();
    expect((await err(send(sup, { clientKey: key, attachmentIds: [theirs.id], payload: payload({ amount: "889.00" }) }))).code).toBe("NOT_FOUND");
    expect(await byKey(key)).toHaveLength(0);
  });
});

describe("sync endpoint (CSRF, sign-in, no caching)", () => {
  const origin = () => new URL(env().APP_URL).origin;
  const post = (body: unknown, headers: Record<string, string>) =>
    route.POST(new Request(`${origin()}/api/offline/sync`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }));
  const body = (c: Ctx, clientKey = randomUUID()) => ({ clientKey, intent: "MONEY_OUT", payload: payload({ amount: "31.00" }), attachmentIds: [], owner: { userId: c.auth.userId, orgId: c.auth.orgId }, confirmDuplicate: true });

  it("refuses a cross-site request and one without an origin", async () => {
    as(sup);
    const key = randomUUID();
    expect((await post(body(sup, key), { origin: "https://evil.example" })).status).toBe(403);
    expect((await post(body(sup, key), {})).status).toBe(403);
    expect(await byKey(key)).toHaveLength(0);
  });

  it("answers 401 without a session (the device keeps the entry) and 200 with one, never cacheable", async () => {
    as(null);
    const key = randomUUID();
    const r1 = await post(body(sup, key), { origin: origin() });
    expect(r1.status).toBe(401);
    expect(await r1.json()).toMatchObject({ ok: false, error: { code: "UNAUTHENTICATED" } });
    expect(await byKey(key)).toHaveLength(0);
    as(sup);
    const r2 = await post(body(sup, key), { origin: origin() });
    expect(r2.status).toBe(200);
    expect(r2.headers.get("cache-control")).toBe("no-store");
    expect(await r2.json()).toMatchObject({ ok: true, data: { status: "SYNCED", voucherStatus: "DRAFT" } });
    expect(await byKey(key)).toHaveLength(1);
  });
});

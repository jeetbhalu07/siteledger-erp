/**
 * Phase 2 PR 3 (P2-M6, P2-M7): entry documents, approval rules and recurring drafts.
 * SYNTHETIC organizations, people, rules and amounts only. The approval rules and policies here are test fixtures,
 * not thresholds for any real business; the real contractor organization is never touched.
 */
import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { RequestContext } from "@/server/auth/session";
import { BASE_JPEG, FAKE_CAMERA, FAKE_GPS_MARKER, jpegWithMetadata, pngOfSize } from "../support/images";

const current: { ctx: RequestContext | null } = { ctx: null };
vi.mock("@/server/auth/session", () => ({ getRequestContext: async () => current.ctx, getCurrentSession: async () => current.ctx?.session ?? null }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": "vitest", "x-request-id": "phase2-attachments" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const acc = await import("@/features/accounting/actions");
const cat = await import("@/features/categories/actions");
const sites = await import("@/features/sites/actions");
const docs = await import("@/features/attachments/actions");
const appr = await import("@/features/approvals/actions");
const rec = await import("@/features/recurring/actions");
const { categoriesData } = await import("@/features/categories/queries");
const { getEntry } = await import("@/features/accounting/queries");
const { pendingApprovals, approvalRulesData } = await import("@/features/approvals/queries");
const { recurringData } = await import("@/features/recurring/queries");
const { uploadFile, readFile } = await import("@/server/files/service");
const { withTenantTx } = await import("@/server/db");
const { createFiscalYear, setPeriodStatus } = await import("@/modules/ledger/service");
const setup = await import("@/modules/setup/service");
const { provisionChart, resolveRole } = await import("@/modules/coa/service");
const { generateDueDrafts, occurrenceKey } = await import("@/modules/recurring/service");
const { runRecurringDrafts } = await import("@/server/jobs/handlers");
const { approvalFingerprint } = await import("@/modules/approvals/service");
const { addMember, contextFor, createOrg, info, ownerDb } = await import("../support/fixtures");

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
let siteA: string;
let siteB: string;
/** "rent" = the synthetic "Machinery hire" category (equipment rental example). */
const cats = { material: "", rent: "" };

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
  voucherDate: "2026-12-05", amount: "1500.00", categoryId: cats.material, siteId: siteA, paymentMode: "CASH", moneyAccountId: cash, ...over,
});
const quick = (payload: Record<string, unknown>, o: { finish?: boolean; attachmentIds?: string[] } = {}) =>
  acc.saveQuickEntryAction({ intent: "MONEY_OUT", payload, clientKey: randomUUID(), finish: o.finish ?? false, confirmDuplicate: true, attachmentIds: o.attachmentIds ?? [] });
const upload = (c: Ctx, bytes: Buffer, purpose = "entry-document", fileName = "bill.jpg") => uploadFile(c.auth, { purpose, fileName, bytes }, info);
const journalCount = () => ownerDb.journalEntry.count({ where: { organizationId: orgId } });
const status = async (id: string) => (await ownerDb.voucher.findUniqueOrThrow({ where: { id } })).status;
const rule = (over: Record<string, unknown> = {}) => ({ name: "Synthetic rule", intent: null, minAmount: null, categoryId: null, siteId: null, requireDocument: false, ...over });

beforeAll(async () => {
  const made = await createOrg("Phase2 Attachments");
  orgId = made.org.id;
  admin = { orgId, userId: made.admin.user.id };
  await tx((t) => setup.saveProfile(t, admin, { legalName: "Phase2 Attachments Test Business" }));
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
  owner2 = await contextFor(orgId, (await addMember(orgId, ["owner"], { allSites: true, totp: true })).user.id);
  accountant = await contextFor(orgId, (await addMember(orgId, ["accountant"], { allSites: true, totp: true })).user.id);
  const s1 = await addMember(orgId, ["site_supervisor"]);
  const s2 = await addMember(orgId, ["site_supervisor"]);
  as(owner);
  siteA = (await ok(sites.createSiteAction({ code: "P3-A", name: "Synthetic Site A", supervisorMembershipId: s1.membership.id }))).id;
  siteB = (await ok(sites.createSiteAction({ code: "P3-B", name: "Synthetic Site B", supervisorMembershipId: s2.membership.id }))).id;
  sup = await contextFor(orgId, s1.user.id);
  otherSup = await contextFor(orgId, s2.user.id);
  await ok(cat.addStarterCategoriesAction({ keys: ["material", "machinery"] }));
  const list = (await categoriesData(owner, { q: "", direction: "", status: "" })).categories;
  cats.material = list.find((c) => c.name === "Material")!.id;
  cats.rent = list.find((c) => c.name === "Machinery hire")!.id;
  for (const id of Object.values(cats)) await ok(cat.approveCategoryAction({ id }));
  const o2 = await createOrg("Phase2 Attachments Other");
  other = await contextFor(o2.org.id, (await addMember(o2.org.id, ["owner"], { allSites: true, totp: true })).user.id);
});

afterAll(async () => {
  current.ctx = null;
  await ownerDb.$disconnect();
});

describe("entry documents (P2-M6)", () => {
  let draftA: string;
  let fileA: string;

  it("removes GPS and camera metadata on upload, keeps the photo date; the stored file is encrypted and checked", async () => {
    const up = await upload(sup, jpegWithMetadata({ orientation: 6 }));
    fileA = up.id;
    const row = await ownerDb.attachment.findUniqueOrThrow({ where: { id: fileA } });
    expect(row.takenAt).toBe("2026-12-09T10:15:30");
    expect(row.ownerType).toBeNull();
    const f = await readFile(sup.auth, fileA, info);
    expect(f.bytes.includes(Buffer.from(FAKE_GPS_MARKER))).toBe(false);
    expect(f.bytes.includes(Buffer.from(FAKE_CAMERA))).toBe(false);
    expect(f.mime).toBe("image/jpeg");
    // Not yet linked: only the uploader can open it.
    await expect(readFile(accountant.auth, fileA, info)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("refuses malformed, wrong-type and oversized files", async () => {
    await expect(upload(sup, Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1, 2, 3]))).rejects.toMatchObject({ messageKey: "files.badType" });
    await expect(upload(sup, Buffer.from("GIF89a....", "latin1"), "entry-document", "x.gif")).rejects.toMatchObject({ messageKey: "files.badType" });
    await expect(upload(sup, Buffer.from("<html><script>alert(1)</script>", "latin1"), "entry-document", "x.jpg")).rejects.toMatchObject({ messageKey: "files.badType" });
    await expect(upload(sup, Buffer.concat([BASE_JPEG, Buffer.alloc(10 * 1024 * 1024)]))).rejects.toMatchObject({ messageKey: "files.tooLarge" });
    await expect(upload(sup, Buffer.alloc(0))).rejects.toMatchObject({ messageKey: "files.tooLarge" });
  });

  it("links to an entry in the user's scope; the entry's site scope decides who can open it; downloads are audited", async () => {
    as(sup);
    draftA = (await ok(quick(out()))).id!;
    await ok(docs.linkEntryDocumentsAction({ voucherId: draftA, attachmentIds: [fileA] }));
    // Supervisor of another site: neither the entry nor its bill.
    await expect(readFile(otherSup.auth, fileA, info)).rejects.toMatchObject({ code: "NOT_FOUND" });
    as(otherSup);
    const mine = await upload(otherSup, BASE_JPEG);
    expect((await err(docs.linkEntryDocumentsAction({ voucherId: draftA, attachmentIds: [mine.id] }))).code).toBe("NOT_FOUND");
    // Another organization.
    await expect(readFile(other.auth, fileA, info)).rejects.toMatchObject({ code: "NOT_FOUND" });
    // People who can see the entry can open it.
    expect((await readFile(accountant.auth, fileA, info)).mime).toBe("image/jpeg");
    const downloads = await ownerDb.auditLog.count({ where: { organizationId: orgId, action: "file.download", entityId: fileA } });
    expect(downloads).toBeGreaterThanOrEqual(1);
    const detail = await getEntry(owner, draftA);
    expect(detail!.documents.map((d) => d.id)).toEqual([fileA]);
    expect(detail!.history.some((h) => h.action === "voucher.attach")).toBe(true);
  });

  it("cannot link someone else's upload or a file twice", async () => {
    as(accountant);
    expect((await err(docs.linkEntryDocumentsAction({ voucherId: draftA, attachmentIds: [fileA] }))).code).toBe("NOT_FOUND");
    const sitePhoto = await upload(sup, BASE_JPEG, "site-photo", "site.jpg");
    as(sup);
    expect((await err(docs.linkEntryDocumentsAction({ voucherId: draftA, attachmentIds: [sitePhoto.id] }))).code).toBe("NOT_FOUND");
  });

  it("documents can be removed only while the entry is a draft; afterwards the app and the database keep them", async () => {
    as(sup);
    const extra = await upload(sup, BASE_JPEG);
    await ok(docs.linkEntryDocumentsAction({ voucherId: draftA, attachmentIds: [extra.id] }));
    await ok(docs.removeEntryDocumentAction({ voucherId: draftA, attachmentId: extra.id, reason: "wrong bill" }));
    expect(await ownerDb.attachment.findUniqueOrThrow({ where: { id: extra.id } }).then((a) => a.deletedAt)).not.toBeNull();
    await expect(readFile(sup.auth, extra.id, info)).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Record the draft (owner), then try to remove its bill.
    as(owner);
    await ok(acc.postEntryAction({ id: draftA }));
    as(sup);
    expect((await err(docs.removeEntryDocumentAction({ voucherId: draftA, attachmentId: fileA, reason: "try" }))).messageKey).toBe("attachment_entry_not_draft");
    await expect(withTenantTx({ orgId, userId: sup.auth.userId }, (t) => t.attachment.update({ where: { id: fileA }, data: { deletedAt: new Date() } }))).rejects.toThrow(/no longer a draft are kept/u);
    // Extra evidence can still be added to a recorded entry (it changes no money).
    const late = await upload(sup, BASE_JPEG);
    expect((await ok(docs.linkEntryDocumentsAction({ voucherId: draftA, attachmentIds: [late.id] }))).linked).toBe(1);
  });
});

describe("approval rules (P2-M7)", () => {
  let bigRule: string;

  it("no rule exists until the owner sets one; only approval.rules.manage manages rules", async () => {
    expect((await approvalRulesData(owner)).rules).toEqual([]);
    for (const c of [accountant, sup]) {
      as(c);
      expect((await err(appr.saveApprovalRuleAction(rule()))).code).toBe("FORBIDDEN");
    }
    as(owner);
    bigRule = (await ok(appr.saveApprovalRuleAction(rule({ name: "Synthetic: site A spending from 1000", intent: "MONEY_OUT", minAmount: "1000", siteId: siteA })))).id;
    expect((await err(appr.saveApprovalRuleAction(rule({ minAmount: "0" })))).code).toBe("VALIDATION");
    as(other);
    expect((await err(appr.setApprovalRuleActiveAction({ id: bigRule, version: 1, active: false }))).code).toBe("NOT_FOUND");
  });

  it("routes matching entries for approval; the rest follow the normal path", async () => {
    as(sup);
    const big = (await ok(quick(out({ amount: "1500.00" }), { finish: true })));
    expect(big.status).toBe("PENDING_APPROVAL");
    // Below the amount: not routed; a supervisor cannot record, so finishing is refused and nothing is saved.
    const before = await ownerDb.voucher.count({ where: { organizationId: orgId } });
    expect((await err(quick(out({ amount: "999.99" }), { finish: true }))).code).toBe("FORBIDDEN");
    expect(await ownerDb.voucher.count({ where: { organizationId: orgId } })).toBe(before);
    // Another site: not routed. The owner records it directly.
    as(owner);
    expect((await ok(quick(out({ amount: "5000.00", siteId: siteB }), { finish: true }))).status).toBe("POSTED");
    const pending = await pendingApprovals(owner);
    const item = pending.find((p) => p.id === big.id)!;
    expect(item.rules).toEqual(["Synthetic: site A spending from 1000"]);
    expect(item.own).toBe(false);
    // Site scope: the other site's supervisor cannot see it in any list.
    expect((await pendingApprovals(otherSup)).some((p) => p.id === big.id)).toBe(false);
  });

  it("separation of duties: nobody approves an entry they prepared or sent (app and database)", async () => {
    as(owner);
    const own = (await ok(quick(out({ amount: "2500.00" }), { finish: true })));
    expect(own.status).toBe("PENDING_APPROVAL");
    expect((await err(acc.approveEntryAction({ id: own.id! }))).messageKey).toBe("voucher_self_approval");
    expect((await pendingApprovals(owner)).find((p) => p.id === own.id)!.own).toBe(true);
    await expect(withTenantTx({ orgId, userId: owner.auth.userId }, (t) =>
      t.voucher.update({ where: { id: own.id! }, data: { status: "APPROVED", approvedById: owner.auth.userId, approvedAt: new Date() } }))).rejects.toThrow(/voucher_approval_sod/u);
    as(owner2);
    await ok(acc.approveEntryAction({ id: own.id! }));
    expect(await status(own.id!)).toBe("APPROVED");
    await ok(acc.postEntryAction({ id: own.id! }));
    expect(await status(own.id!)).toBe("POSTED");
  });

  it("no bypass: an entry that needs approval cannot be recorded before it is approved, by anyone", async () => {
    as(sup);
    const v = (await ok(quick(out({ amount: "1200.00" }))));
    expect(v.status).toBe("DRAFT");
    expect((await err(acc.postEntryAction({ id: v.id! }))).code).toBe("FORBIDDEN"); // no voucher.post
    as(owner);
    expect((await err(acc.postEntryAction({ id: v.id! }))).messageKey).toBe("voucher_needs_approval");
    as(sup);
    await ok(acc.submitEntryAction({ id: v.id! }));
    as(owner);
    expect((await err(acc.postEntryAction({ id: v.id! }))).messageKey).toBe("voucher_needs_approval");
    expect(await status(v.id!)).toBe("PENDING_APPROVAL");
  });

  it("stale approvals: approved figures are frozen; a change needs a new approval", async () => {
    as(sup);
    const v = (await ok(quick(out({ amount: "1300.00" }), { finish: true })));
    as(accountant);
    await ok(acc.approveEntryAction({ id: v.id! }));
    const row = await ownerDb.voucher.findUniqueOrThrow({ where: { id: v.id! }, include: { lines: true } });
    expect(row.approvedFingerprint).toBe(approvalFingerprint(row));
    // The database refuses any change to an approved entry's money details.
    await expect(withTenantTx({ orgId, userId: owner.auth.userId }, (t) => t.voucher.update({ where: { id: v.id! }, data: { totalAmount: "9999.00" } }))).rejects.toThrow(/cannot be changed/u);
    await expect(withTenantTx({ orgId, userId: owner.auth.userId }, (t) => t.voucherLine.updateMany({ where: { voucherId: v.id! }, data: { narration: "x" } }))).rejects.toThrow(/only in a draft/u);
    // Rejecting (back to draft) clears the approval; after an edit it must be approved again.
    as(owner);
    await ok(acc.returnEntryAction({ id: v.id!, reason: "Synthetic: amount looks wrong" }));
    const back = await getEntry(sup, v.id!);
    expect(back!.status).toBe("DRAFT");
    expect(back!.returnReason).toBe("Synthetic: amount looks wrong");
    expect((await ownerDb.voucher.findUniqueOrThrow({ where: { id: v.id! } })).approvedFingerprint).toBeNull();
    as(sup);
    await ok(acc.updateEntryAction({ id: v.id!, version: back!.version, payload: out({ amount: "1350.00" }), finish: true }));
    expect(await status(v.id!)).toBe("PENDING_APPROVAL");
    as(owner);
    expect((await err(acc.postEntryAction({ id: v.id! }))).messageKey).toBe("voucher_needs_approval");
    await ok(acc.approveEntryAction({ id: v.id! }));
    await ok(acc.postEntryAction({ id: v.id! }));
  });

  it("required documents: a matching entry cannot be sent, approved or recorded without a bill", async () => {
    as(owner);
    const docRule = (await ok(appr.saveApprovalRuleAction(rule({ name: "Synthetic: rent needs a receipt", categoryId: cats.rent, requireDocument: true })))).id;
    as(sup);
    expect((await err(quick(out({ categoryId: cats.rent, amount: "100.00" }), { finish: true }))).messageKey).toBe("approval_document_required");
    const photo = await upload(sup, jpegWithMetadata());
    const v = await ok(quick(out({ categoryId: cats.rent, amount: "100.00" }), { finish: true, attachmentIds: [photo.id] }));
    expect(v.status).toBe("PENDING_APPROVAL");
    as(owner);
    await ok(appr.setApprovalRuleActiveAction({ id: docRule, version: 1, active: false }));
    expect((await approvalRulesData(owner)).rules.find((r) => r.id === docRule)!.isActive).toBe(false);
    // Switched off: rent entries no longer need it (the earlier rule still covers site A from 1000).
    as(sup);
    expect((await err(quick(out({ categoryId: cats.rent, amount: "100.00" }), { finish: true }))).code).toBe("FORBIDDEN");
  });

  it("approval never writes to the books; only recording does", async () => {
    as(sup);
    const v = (await ok(quick(out({ amount: "1100.00" }), { finish: true })));
    const n = await journalCount();
    as(owner);
    await ok(acc.approveEntryAction({ id: v.id! }));
    expect(await journalCount()).toBe(n);
    await ok(acc.postEntryAction({ id: v.id! }));
    expect(await journalCount()).toBe(n + 1);
  });
});

describe("recurring draft entries (P2-M7)", () => {
  let tpl: string;
  const payload = { amount: "18000.00", categoryId: "", siteId: null as string | null, partyId: null, paymentMode: "CASH" as const, moneyAccountId: "", narration: "Synthetic equipment rental" };

  it("only recurring.manage sets up templates; a template is validated like a real entry", async () => {
    payload.categoryId = cats.rent;
    payload.moneyAccountId = cash;
    payload.siteId = siteB;
    const input = { name: "Synthetic mixer rental", intent: "MONEY_OUT" as const, payload, frequency: "MONTHLY" as const, dayOfMonth: 31, weekday: null, startDate: "2026-04-01", endDate: null };
    as(sup);
    expect((await err(rec.saveRecurringTemplateAction(input))).code).toBe("FORBIDDEN");
    as(accountant);
    expect((await err(rec.saveRecurringTemplateAction({ ...input, payload: { ...payload, moneyAccountId: randomUUID() } }))).code).toBe("VALIDATION");
    tpl = (await ok(rec.saveRecurringTemplateAction(input))).id;
    const t = (await recurringData(accountant)).templates.find((x) => x.id === tpl)!;
    // Never back-fills: the first date is on or after today.
    expect(t.nextRunDate! >= t.startDate).toBe(true);
    expect(t.status).toBe("ACTIVE");
  });

  it("makes drafts only, once per date: repeated and concurrent runs, and a deleted draft, never duplicate", async () => {
    // Move the schedule back so dates are due (fixture), then catch up to a fixed "today".
    await ownerDb.recurringTemplate.update({ where: { id: tpl }, data: { nextRunDate: new Date("2026-10-31T00:00:00Z") } });
    const journals = await journalCount();
    const run = () => withTenantTx({ orgId, userId: accountant.auth.userId }, (t) => generateDueDrafts(t, orgId, tpl, "2026-12-31", { requestId: "test" }));
    const results = await Promise.allSettled([run(), run(), run()]);
    const created = results.reduce((a, r) => a + (r.status === "fulfilled" ? r.value.created : 0), 0);
    expect(created).toBe(3); // 31 Oct, 30 Nov, 31 Dec
    const made = await ownerDb.voucher.findMany({ where: { organizationId: orgId, recurringTemplateId: tpl }, orderBy: { voucherDate: "asc" } });
    expect(made.map((v) => v.voucherDate.toISOString().slice(0, 10))).toEqual(["2026-10-31", "2026-11-30", "2026-12-31"]);
    expect(made.every((v) => v.status === "DRAFT" && v.createdById === accountant.auth.userId && v.approvedById === null && v.journalEntryId === null)).toBe(true);
    expect(made[0]!.clientKey).toBe(occurrenceKey(tpl, "2026-10-31"));
    expect(await journalCount()).toBe(journals);
    expect((await run()).created).toBe(0);
    // A deleted draft keeps its date: it is not made again.
    as(accountant);
    await ok(acc.deleteDraftAction({ id: made[0]!.id }));
    await ownerDb.recurringTemplate.update({ where: { id: tpl }, data: { nextRunDate: new Date("2026-10-31T00:00:00Z") } });
    const again = await run();
    expect(again.created).toBe(0);
    expect(again.skipped).toBe(3);
    const occ = await ownerDb.recurringOccurrence.findFirstOrThrow({ where: { templateId: tpl, occurrenceDate: new Date("2026-10-31T00:00:00Z") } });
    expect(occ.voucherId).toBeNull();
  });

  it("a date that cannot be made is recorded with the reason; pause and resume skip the paused dates", async () => {
    as(owner);
    await ok(cat.setCategoryActiveAction({ id: cats.rent, active: false }));
    await ownerDb.recurringTemplate.update({ where: { id: tpl }, data: { nextRunDate: new Date("2027-01-31T00:00:00Z") } });
    const r = await withTenantTx({ orgId, userId: accountant.auth.userId }, (t) => generateDueDrafts(t, orgId, tpl, "2027-01-31", { requestId: "test" }));
    expect(r).toEqual({ created: 0, failed: 1, skipped: 0 });
    const failed = await ownerDb.recurringOccurrence.findFirstOrThrow({ where: { templateId: tpl, occurrenceDate: new Date("2027-01-31T00:00:00Z") } });
    expect(failed.status).toBe("FAILED");
    expect(failed.error).toBeTruthy();
    await ok(cat.setCategoryActiveAction({ id: cats.rent, active: true }));
    as(accountant);
    const v = (await recurringData(accountant)).templates.find((x) => x.id === tpl)!;
    await ok(rec.setRecurringStatusAction({ id: tpl, version: v.version, status: "PAUSED" }));
    expect((await withTenantTx({ orgId, userId: accountant.auth.userId }, (t) => generateDueDrafts(t, orgId, tpl, "2027-12-31", { requestId: "test" }))).created).toBe(0);
    const p = (await recurringData(accountant)).templates.find((x) => x.id === tpl)!;
    await ok(rec.setRecurringStatusAction({ id: tpl, version: p.version, status: "ACTIVE" }));
    const resumed = (await recurringData(accountant)).templates.find((x) => x.id === tpl)!;
    expect(resumed.nextRunDate! >= resumed.startDate && resumed.nextRunDate! >= p.nextRunDate!).toBe(true);
  });

  it("the worker job finds due templates across organizations (ids only) and is safe to re-run", async () => {
    const d = (await recurringData(accountant)).templates.find((x) => x.id === tpl)!;
    const due = d.nextRunDate!;
    const first = await runRecurringDrafts(due);
    expect(first.ok).toBe(true);
    expect(first.created).toBeGreaterThanOrEqual(1);
    const second = await runRecurringDrafts(due);
    expect(second.created).toBe(0);
    const run = await ownerDb.opsRun.findFirstOrThrow({ where: { kind: "RECURRING_DRAFTS" }, orderBy: { startedAt: "desc" } });
    expect(run.status).toBe("SUCCESS");
    // Generated drafts follow the normal path: someone else approves and records them.
    const v = await ownerDb.voucher.findFirstOrThrow({ where: { recurringTemplateId: tpl, status: "DRAFT", voucherDate: new Date(`${due}T00:00:00Z`) } });
    expect(v.journalEntryId).toBeNull();
  });

  it("ending a template stops it for good; another organization cannot touch it", async () => {
    as(other);
    expect((await err(rec.runRecurringNowAction({ id: tpl }))).code).toBe("NOT_FOUND");
    expect((await err(rec.setRecurringStatusAction({ id: tpl, version: 1, status: "PAUSED" }))).code).toBe("NOT_FOUND");
    as(accountant);
    const t = (await recurringData(accountant)).templates.find((x) => x.id === tpl)!;
    await ok(rec.setRecurringStatusAction({ id: tpl, version: t.version, status: "ENDED" }));
    const e = (await recurringData(accountant)).templates.find((x) => x.id === tpl)!;
    expect(e.status).toBe("ENDED");
    expect((await err(rec.setRecurringStatusAction({ id: tpl, version: e.version, status: "ACTIVE" }))).messageKey).toBe("recurring_ended");
    await expect(ownerDb.recurringTemplate.delete({ where: { id: tpl } })).rejects.toThrow(/records are kept/u);
  });
});

describe("pre-merge review regressions (ADR-0039)", () => {
  it("import provenance cannot be forged: only an approved opening-balance batch, set once, approved by the batch approver", async () => {
    as(owner);
    const draft = (await ok(quick(out({ amount: "1234.00", siteId: siteB })))) as { id: string };
    const book = (await ownerDb.voucher.findUniqueOrThrow({ where: { id: draft.id } })).bookId;
    const batch = await ownerDb.importBatch.create({ data: {
      organizationId: orgId, kind: "OPENING_BALANCES", fileName: "synthetic-forgery.csv", mapping: {}, createdById: owner.auth.userId,
      fileSha256: createHash("sha256").update(randomUUID()).digest("hex"), asOfDate: new Date("2026-04-01T00:00:00Z"),
    } });
    const app = <T>(fn: Parameters<typeof withTenantTx<T>>[1]) => withTenantTx({ orgId, userId: owner.auth.userId }, fn);
    const opening = (over: Record<string, unknown> = {}) => ({
      organizationId: orgId, bookId: book, voucherType: "OPENING", intent: "OPENING_BALANCE", voucherDate: new Date("2026-04-01T00:00:00Z"),
      totalAmount: "10.00", createdById: owner.auth.userId, importBatchId: batch.id, narration: "synthetic", ...over,
    }) as never;
    // An ordinary entry cannot be attached to a batch.
    await expect(app((t) => t.voucher.update({ where: { id: draft.id }, data: { importBatchId: batch.id } }))).rejects.toThrow(/cannot be changed/u);
    // Not from a batch that is not approved.
    await expect(app((t) => t.voucher.create({ data: opening() }))).rejects.toThrow(/approved import batch/u);
    await ownerDb.importBatch.update({ where: { id: batch.id }, data: { status: "APPROVED", approvedById: owner2.auth.userId, approvedAt: new Date() } });
    // Not for any other kind of entry.
    await expect(app((t) => t.voucher.create({ data: opening({ intent: "MONEY_OUT" }) }))).rejects.toThrow(/only opening balances/u);
    const v = await app((t) => t.voucher.create({ data: opening() }));
    // One entry per batch.
    await expect(app((t) => t.voucher.create({ data: opening() }))).rejects.toThrow();
    // Approved only by the batch's approver: not by its creator, not by anyone else.
    await expect(app((t) => t.voucher.update({ where: { id: v.id }, data: { status: "APPROVED", approvedById: owner.auth.userId } }))).rejects.toThrow(/approver of its batch/u);
    await expect(app((t) => t.voucher.update({ where: { id: v.id }, data: { status: "APPROVED", approvedById: accountant.auth.userId } }))).rejects.toThrow(/approver of its batch/u);
    // The provenance cannot be removed to dodge the rules either.
    await expect(app((t) => t.voucher.update({ where: { id: v.id }, data: { importBatchId: null } }))).rejects.toThrow(/cannot be changed/u);
    await app((t) => t.voucher.update({ where: { id: v.id }, data: { status: "APPROVED", approvedById: owner2.auth.userId } }));
    await app((t) => t.voucher.update({ where: { id: v.id }, data: { status: "CANCELLED" } }));
    // Every other entry still needs a different approver (database CHECK).
    await expect(app((t) => t.voucher.update({ where: { id: draft.id }, data: { status: "APPROVED", approvedById: owner.auth.userId } }))).rejects.toThrow(/voucher_approval_sod/u);
  });

  it("a picture that declares a huge size is refused before it is stored", async () => {
    const before = await ownerDb.attachment.count({ where: { organizationId: orgId } });
    await expect(upload(sup, pngOfSize(60_000, 40_000), "entry-document", "huge.png")).rejects.toMatchObject({ code: "VALIDATION", messageKey: "files.tooManyPixels" });
    await expect(upload(sup, pngOfSize(12_001, 10), "entry-document", "wide.png")).rejects.toMatchObject({ messageKey: "files.tooManyPixels" });
    expect(await ownerDb.attachment.count({ where: { organizationId: orgId } })).toBe(before);
    expect((await upload(sup, pngOfSize(4000, 3000), "entry-document", "ok.png")).id).toBeTruthy();
  });

  it("recurring drafts: none for a suspended organization; a draft in a locked month cannot be recorded", async () => {
    const dueHere = async () => (await ownerDb.$queryRaw<{ organization_id: string }[]>`SELECT organization_id FROM recurring_due('2099-12-31'::date)`)
      .filter((r) => r.organization_id === orgId).length;
    const tpl2 = await ownerDb.recurringTemplate.create({ data: {
      organizationId: orgId, name: "Synthetic suspended check", intent: "MONEY_OUT", payload: {}, frequency: "MONTHLY", dayOfMonth: 1,
      startDate: new Date("2026-04-01T00:00:00Z"), nextRunDate: new Date("2099-01-01T00:00:00Z"), createdById: accountant.auth.userId,
    } });
    expect(await dueHere()).toBeGreaterThanOrEqual(1);
    await ownerDb.organization.update({ where: { id: orgId }, data: { status: "SUSPENDED" } });
    try {
      expect(await dueHere()).toBe(0);
    } finally {
      await ownerDb.organization.update({ where: { id: orgId }, data: { status: "ACTIVE" } });
    }
    await ownerDb.recurringTemplate.update({ where: { id: tpl2.id }, data: { status: "ENDED", nextRunDate: null } });

    // A recurring draft is an ordinary draft: recording it still checks the month.
    const v = await ownerDb.voucher.findFirstOrThrow({ where: { organizationId: orgId, recurringTemplateId: { not: null }, status: "DRAFT", voucherDate: new Date("2026-11-30T00:00:00Z") } });
    const period = await ownerDb.accountingPeriod.findFirstOrThrow({ where: { organizationId: orgId, startDate: { lte: v.voucherDate }, endDate: { gte: v.voucherDate } } });
    await tx((t) => setPeriodStatus(t, admin, { periodId: period.id, status: "LOCKED", reason: "Synthetic lock for test" }));
    try {
      as(owner);
      expect((await err(acc.postEntryAction({ id: v.id }))).messageKey).toBe("ledger_period_locked");
      expect(await status(v.id)).toBe("DRAFT");
    } finally {
      await tx((t) => setPeriodStatus(t, admin, { periodId: period.id, status: "OPEN", reason: "Synthetic reopen for test" }));
    }
  });
});

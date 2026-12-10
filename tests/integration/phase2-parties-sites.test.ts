/**
 * Phase 2 PR 1: parties and sites (master data, site scope, site files).
 * SYNTHETIC organizations and records only.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { RequestContext } from "@/server/auth/session";

const current: { ctx: RequestContext | null } = { ctx: null };
vi.mock("@/server/auth/session", () => ({ getRequestContext: async () => current.ctx, getCurrentSession: async () => current.ctx?.session ?? null }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": "vitest", "x-request-id": "phase2-sites" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const parties = await import("@/features/parties/actions");
const sites = await import("@/features/sites/actions");
const pq = await import("@/features/parties/queries");
const sq = await import("@/features/sites/queries");
const { uploadFile, readFile } = await import("@/server/files/service");
const { withTenantTx } = await import("@/server/db");
const { ensureBusinessBook } = await import("@/modules/ledger/service");
const { addMember, contextFor, createOrg, info, ownerDb, PNG_1PX } = await import("../support/fixtures");

let orgId: string;
let ownerCtx: RequestContext;
let supCtx: RequestContext;
let supMembershipId: string;
let otherSupCtx: RequestContext;
let entryCtx: RequestContext;
let readCtx: RequestContext;
let otherOrgCtx: RequestContext;

const as = (ctx: RequestContext) => { current.ctx = ctx; };
const refresh = async (ctx: RequestContext) => contextFor(ctx.auth.orgId, ctx.auth.userId);

const party = (over: Record<string, unknown> = {}) => ({ name: "Synthetic Cement Traders", kinds: ["SUPPLIER"], phone: "9876500001", ...over });
const site = (over: Record<string, unknown> = {}) => ({ code: `S-${randomUUID().slice(0, 6).toUpperCase()}`, name: "Synthetic Tower", ...over });

async function okData<T>(p: Promise<{ ok: boolean; data?: T; error?: unknown }>): Promise<T> {
  const r = await p;
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r)}`);
  return r.data as T;
}

beforeAll(async () => {
  const { org, admin } = await createOrg("Phase2 Sites");
  orgId = org.id;
  const owner = await addMember(orgId, ["owner"], { allSites: true, totp: true });
  ownerCtx = await contextFor(orgId, owner.user.id);
  const sup = await addMember(orgId, ["site_supervisor"]);
  supMembershipId = sup.membership.id;
  supCtx = await contextFor(orgId, sup.user.id);
  otherSupCtx = await contextFor(orgId, (await addMember(orgId, ["site_supervisor"])).user.id);
  entryCtx = await contextFor(orgId, (await addMember(orgId, ["data_entry"])).user.id);
  readCtx = await contextFor(orgId, (await addMember(orgId, ["read_only"])).user.id);
  const other = await createOrg("Phase2 Other");
  otherOrgCtx = await contextFor(other.org.id, other.admin.user.id);
  void admin;
});

afterAll(async () => {
  current.ctx = null;
  await ownerDb.$disconnect();
});

describe("parties", () => {
  it("creates a party with a code; PAN and bank details are stored encrypted and masked", async () => {
    as(ownerCtx);
    const r = await okData(parties.createPartyAction(party({ name: "Encrypted Supplier", phone: "9876500002", pan: "ABCDE1234F", bankName: "Demo Bank", bankAccountNo: "001234567890", bankIfsc: "DEMO0001234" })));
    expect(r.status).toBe("SAVED");
    const row = await ownerDb.party.findUniqueOrThrow({ where: { id: (r as { id: string }).id } });
    expect(row.code).toMatch(/^P-\d{4}$/u);
    expect(row.panEnc).not.toContain("ABCDE1234F");
    expect(row.bankEnc).not.toContain("001234567890");
    expect(row.panMasked).toBe("ABXXXXX34F");
    expect(row.bankMasked).toBe("Demo Bank XXXX7890");
    const audit = await ownerDb.auditLog.findFirstOrThrow({ where: { organizationId: orgId, action: "party.create", entityId: row.id } });
    expect(JSON.stringify([audit.before, audit.after])).not.toContain("ABCDE1234F");
    expect(JSON.stringify([audit.before, audit.after])).not.toContain("001234567890");
    // The edit form reveals them only to party.manage.
    const full = await pq.getParty(ownerCtx, row.id);
    expect(full.form.pan).toBe("ABCDE1234F");
    const masked = await pq.getParty(readCtx, row.id);
    expect(masked.form.pan).toBe("");
    expect(masked.form.bankAccountNo).toBe("");
    expect(masked.panMasked).toBe(row.panMasked);
  });

  it("warns about a likely duplicate and saves only after confirmation", async () => {
    as(ownerCtx);
    await okData(parties.createPartyAction(party({ name: "Shree Ganesh Hardware", phone: "9876500010" })));
    const dup = await okData(parties.createPartyAction(party({ name: "shree ganesh  hardware.", phone: null })));
    expect(dup.status).toBe("POSSIBLE_DUPLICATE");
    expect((dup as { matches: { name: string }[] }).matches[0]!.name).toBe("Shree Ganesh Hardware");
    const byPhone = await okData(parties.createPartyAction(party({ name: "Totally Different Name", phone: "9876500010" })));
    expect(byPhone.status).toBe("POSSIBLE_DUPLICATE");
    const saved = await okData(parties.createPartyAction(party({ name: "Shree Ganesh Hardware", phone: null, confirmDuplicate: true })));
    expect(saved.status).toBe("SAVED");
  });

  it("FU-1: Gujarati names that differ only by vowel signs are not duplicates; the same name is", async () => {
    as(ownerCtx);
    await okData(parties.createPartyAction(party({ name: "મજૂરી સપ્લાયર્સ", phone: null })));
    // Same consonants, different vowel signs (matras): a different name, no warning.
    const other = await okData(parties.createPartyAction(party({ name: "મજર સપ્લાયર્સ", phone: null })));
    expect(other.status).toBe("SAVED");
    // Same name with different spacing and punctuation: still a likely duplicate.
    const dup = await okData(parties.createPartyAction(party({ name: "મજૂરી  સપ્લાયર્સ.", phone: null })));
    expect(dup.status).toBe("POSSIBLE_DUPLICATE");
  });

  it("FU-1: the key recompute updates only out-of-date keys and is idempotent", async () => {
    const { staleKeys } = await import("../../scripts/recompute-party-name-keys");
    const { partyNameKey } = await import("@/modules/parties/schemas");
    const row = await ownerDb.party.findFirstOrThrow({ where: { organizationId: orgId, name: "મજૂરી સપ્લાયર્સ" } });
    // Simulate a key written by the old function (vowel signs dropped).
    await ownerDb.party.update({ where: { id: row.id }, data: { nameKey: "મજરસપલયરસ" } });
    const before = await ownerDb.party.findMany({ where: { organizationId: orgId }, select: { id: true, name: true, nameKey: true } });
    const stale = staleKeys(before.map((p) => ({ id: p.id, name: p.name, name_key: p.nameKey })));
    expect(stale).toEqual([{ id: row.id, key: partyNameKey("મજૂરી સપ્લાયર્સ") }]);
    const { execFileSync } = await import("node:child_process");
    const out = execFileSync("npx", ["tsx", "--conditions=react-server", "scripts/recompute-party-name-keys.ts", "--apply", process.env.MIGRATION_DATABASE_URL!], { encoding: "utf8" });
    expect(out).toMatch(/updated \d+ keys/u);
    expect((await ownerDb.party.findUniqueOrThrow({ where: { id: row.id } })).nameKey).toBe(partyNameKey("મજૂરી સપ્લાયર્સ"));
    const again = execFileSync("npx", ["tsx", "--conditions=react-server", "scripts/recompute-party-name-keys.ts", "--apply", process.env.MIGRATION_DATABASE_URL!], { encoding: "utf8" });
    expect(again).toMatch(/keys out of date: 0/u);
  });

  it("refuses a GSTIN already used by another party", async () => {
    as(ownerCtx);
    await okData(parties.createPartyAction(party({ name: "GST Party One", phone: null, gstin: "24ABCDE1234F1Z5" })));
    const r = await parties.createPartyAction(party({ name: "GST Party Two", phone: null, gstin: "24abcde1234f1z5", confirmDuplicate: true }));
    expect(r.ok).toBe(false);
    expect(r.ok ? null : r.error.messageKey).toBe("party_gstin_taken");
  });

  it("does not assume GST: a party without GSTIN is valid and nothing is posted", async () => {
    as(ownerCtx);
    const before = await ownerDb.journalEntry.count({ where: { organizationId: orgId } });
    const r = await okData(parties.createPartyAction(party({ name: "Unregistered Mason", kinds: ["CONTRACTOR"], phone: null })));
    expect(r.status).toBe("SAVED");
    expect(await ownerDb.journalEntry.count({ where: { organizationId: orgId } })).toBe(before);
  });

  it("parties can have several roles, are never deleted and can be made inactive", async () => {
    as(ownerCtx);
    const r = await okData(parties.createPartyAction(party({ name: "Client And Supplier Co", kinds: ["CLIENT", "SUPPLIER"], phone: null })));
    const id = (r as { id: string }).id;
    expect((await ownerDb.party.findUniqueOrThrow({ where: { id } })).kinds).toEqual(["CLIENT", "SUPPLIER"]);
    await okData(parties.setPartyActiveAction({ id, active: false }));
    expect((await ownerDb.party.findUniqueOrThrow({ where: { id } })).isActive).toBe(false);
    await expect(withTenantTx({ orgId, userId: ownerCtx.auth.userId }, (t) => t.party.delete({ where: { id } }))).rejects.toThrow();
    await expect(ownerDb.party.delete({ where: { id } })).rejects.toThrow(/kept/u);
  });

  it("detects a stale edit (version check)", async () => {
    as(ownerCtx);
    const r = await okData(parties.createPartyAction(party({ name: "Versioned Party", phone: null })));
    const id = (r as { id: string }).id;
    const p = await pq.getParty(ownerCtx, id);
    await okData(parties.updatePartyAction({ id, version: p.version, data: { ...p.form, notes: "first" } }));
    const stale = await parties.updatePartyAction({ id, version: p.version, data: { ...p.form, notes: "second" } });
    expect(stale.ok ? null : stale.error.messageKey).toBe("record_changed");
  });

  it("other organizations cannot see or change a party", async () => {
    as(ownerCtx);
    const r = await okData(parties.createPartyAction(party({ name: "Tenant Private Party", phone: null })));
    const id = (r as { id: string }).id;
    await expect(pq.getParty(otherOrgCtx, id)).rejects.toThrow();
    as(otherOrgCtx);
    const p = await pq.getParty(ownerCtx, id);
    const res = await parties.updatePartyAction({ id, version: p.version, data: { ...p.form, name: "Hijacked" } });
    expect(res.ok).toBe(false);
    expect((await ownerDb.party.findUniqueOrThrow({ where: { id } })).name).toBe("Tenant Private Party");
  });
});

describe("sites", () => {
  let clientId: string;
  let siteId: string;

  beforeAll(async () => {
    as(ownerCtx);
    clientId = ((await okData(parties.createPartyAction(party({ name: "Synthetic Client Developers", kinds: ["CLIENT"], phone: null })))) as { id: string }).id;
  });

  it("creates a site with client, contract record and supervisor; the supervisor gets access", async () => {
    as(ownerCtx);
    const r = await okData(sites.createSiteAction(site({
      code: "S-101", clientPartyId: clientId, projectType: "RESIDENTIAL", contractType: "LUMP_SUM", contractAmount: "12500000.50",
      startDate: "2026-04-01", expectedEndDate: "2027-03-31", retentionPct: "5", city: "Surat", supervisorMembershipId: supMembershipId,
    })));
    siteId = r.id;
    const row = await ownerDb.site.findUniqueOrThrow({ where: { id: siteId } });
    expect(row.status).toBe("UPCOMING");
    expect(row.contractAmount!.toString()).toBe("12500000.5");
    expect(await ownerDb.membershipSite.count({ where: { membershipId: supMembershipId, siteId } })).toBe(1);
    expect(await ownerDb.siteStatusChange.count({ where: { siteId } })).toBe(1);
    // A contract amount is a record: nothing reaches the books.
    expect(await ownerDb.journalLine.count({ where: { siteId } })).toBe(0);
    supCtx = await refresh(supCtx);
  });

  it("refuses a duplicate code, a non-client party and an end date before the start", async () => {
    as(ownerCtx);
    const dup = await sites.createSiteAction(site({ code: "s-101" }));
    expect(dup.ok ? null : dup.error.messageKey).toBe("site_code_taken");
    const supplier = ((await okData(parties.createPartyAction(party({ name: "Only A Supplier", phone: null })))) as { id: string }).id;
    const notClient = await sites.createSiteAction(site({ clientPartyId: supplier }));
    expect(notClient.ok ? null : notClient.error.messageKey).toBe("site_client_not_client");
    const dates = await sites.createSiteAction(site({ startDate: "2026-05-01", expectedEndDate: "2026-04-01" }));
    expect(dates.ok).toBe(false);
  });

  it("follows the status lifecycle; completion is not financial closure", async () => {
    as(ownerCtx);
    const v = async () => (await ownerDb.site.findUniqueOrThrow({ where: { id: siteId } })).version;
    const toCompleted = await sites.changeSiteStatusAction({ id: siteId, version: await v(), to: "COMPLETED", reason: null, onDate: null });
    expect(toCompleted.ok ? null : toCompleted.error.messageKey).toBe("site_status_not_allowed");
    await okData(sites.changeSiteStatusAction({ id: siteId, version: await v(), to: "ACTIVE", reason: null, onDate: null }));
    const hold = await sites.changeSiteStatusAction({ id: siteId, version: await v(), to: "ON_HOLD", reason: null, onDate: null });
    expect(hold.ok).toBe(false);
    await okData(sites.changeSiteStatusAction({ id: siteId, version: await v(), to: "ON_HOLD", reason: "Client asked to pause", onDate: null }));
    await okData(sites.changeSiteStatusAction({ id: siteId, version: await v(), to: "ACTIVE", reason: null, onDate: null }));
    await okData(sites.changeSiteStatusAction({ id: siteId, version: await v(), to: "COMPLETED", reason: null, onDate: "2026-12-01" }));
    const done = await ownerDb.site.findUniqueOrThrow({ where: { id: siteId } });
    expect(done.status).toBe("COMPLETED");
    expect(done.actualEndDate?.toISOString().slice(0, 10)).toBe("2026-12-01");
    // CLOSED (financial closure) is Phase 7: unreachable through the app and refused by the database.
    const closed = await sites.changeSiteStatusAction({ id: siteId, version: await v(), to: "CLOSED" as never, reason: "x", onDate: null });
    expect(closed.ok).toBe(false);
    await expect(ownerDb.site.update({ where: { id: siteId }, data: { status: "CLOSED" } })).rejects.toThrow(/closure/u);
    // Reopening needs a reason and clears the completion date.
    await okData(sites.changeSiteStatusAction({ id: siteId, version: await v(), to: "ACTIVE", reason: "Snag work", onDate: null }));
    expect((await ownerDb.site.findUniqueOrThrow({ where: { id: siteId } })).actualEndDate).toBeNull();
    expect(await ownerDb.siteStatusChange.count({ where: { siteId } })).toBe(6);
  });

  it("sites are never deleted, and status history cannot be changed", async () => {
    await expect(ownerDb.site.delete({ where: { id: siteId } })).rejects.toThrow(/kept/u);
    const h = await ownerDb.siteStatusChange.findFirstOrThrow({ where: { siteId } });
    await expect(ownerDb.siteStatusChange.update({ where: { id: h.id }, data: { reason: "edited" } })).rejects.toThrow();
  });

  it("records progress history; the newest date wins", async () => {
    as(supCtx);
    await okData(sites.recordProgressAction({ siteId, asOf: "2026-11-01", progressPct: "40", note: "Slab 4" }));
    await okData(sites.recordProgressAction({ siteId, asOf: "2026-10-01", progressPct: "30", note: "Late reading" }));
    expect((await ownerDb.site.findUniqueOrThrow({ where: { id: siteId } })).progressPct.toString()).toBe("40");
    const bad = await sites.recordProgressAction({ siteId, asOf: "2026-11-02", progressPct: "140", note: null });
    expect(bad.ok).toBe(false);
    const future = await sites.recordProgressAction({ siteId, asOf: "2099-01-01", progressPct: "50", note: null });
    expect(future.ok ? null : future.error.messageKey).toBe("site_future_date");
  });

  it("milestones and change orders (records only)", async () => {
    as(supCtx);
    const m = await okData(sites.saveMilestoneAction({ siteId, title: "Foundation", plannedDate: "2026-06-01", status: "PLANNED" }));
    await okData(sites.saveMilestoneAction({ id: m.id, siteId, title: "Foundation", status: "DONE", doneDate: "2026-06-10" }));
    const noDate = await sites.saveMilestoneAction({ id: m.id, siteId, title: "Foundation", status: "DONE" });
    expect(noDate.ok).toBe(false);
    // Supervisors cannot add change orders (site.manage).
    const co = await sites.addChangeOrderAction({ siteId, number: "CO-1", description: "Extra balcony", amount: "150000" });
    expect(co.ok ? null : co.error.code).toBe("FORBIDDEN");
    as(ownerCtx);
    const c = await okData(sites.addChangeOrderAction({ siteId, number: "CO-1", description: "Extra balcony", amount: "150000" }));
    await okData(sites.addChangeOrderAction({ siteId, number: "CO-2", description: "Drop compound wall", amount: "40000", reduction: true }));
    expect((await ownerDb.siteChangeOrder.findFirstOrThrow({ where: { siteId, number: "CO-2" } })).amount.toString()).toBe("-40000");
    await okData(sites.decideChangeOrderAction({ id: c.id, status: "APPROVED_BY_CLIENT", decidedOn: "2026-07-01" }));
    const again = await sites.decideChangeOrderAction({ id: c.id, status: "REJECTED", decidedOn: "2026-07-02" });
    expect(again.ok ? null : again.error.messageKey).toBe("site_change_order_decided");
    expect(await ownerDb.journalLine.count({ where: { siteId } })).toBe(0);
  });

  it("site scope: unassigned users cannot see or act on a site (NOT_FOUND, not FORBIDDEN)", async () => {
    const list = await sq.listSites(otherSupCtx, sq.siteFilters({ status: "all" }));
    expect(list.rows.find((s) => s.id === siteId)).toBeUndefined();
    expect((await sq.listSites(supCtx, sq.siteFilters({ status: "all" }))).rows.map((s) => s.id)).toContain(siteId);
    await expect(sq.getSite(otherSupCtx, siteId)).rejects.toThrow();
    as(otherSupCtx);
    const r = await sites.recordProgressAction({ siteId, asOf: "2026-11-05", progressPct: "45", note: null });
    expect(r.ok ? null : r.error.code).toBe("NOT_FOUND");
    // Filters cannot widen access: searching for the code returns nothing.
    expect((await sq.listSites(otherSupCtx, sq.siteFilters({ q: "S-101", status: "all" }))).rows).toHaveLength(0);
    // Another organization cannot see it either.
    await expect(sq.getSite(otherOrgCtx, siteId)).rejects.toThrow();
  });

  it("revoked site access takes effect on the next request", async () => {
    await ownerDb.membershipSite.delete({ where: { membershipId_siteId: { membershipId: supMembershipId, siteId } } });
    const revoked = await refresh(supCtx);
    as(revoked);
    const r = await sites.recordProgressAction({ siteId, asOf: "2026-11-06", progressPct: "46", note: null });
    expect(r.ok ? null : r.error.code).toBe("NOT_FOUND");
    await ownerDb.membershipSite.create({ data: { organizationId: orgId, membershipId: supMembershipId, siteId } });
    supCtx = await refresh(supCtx);
  });

  it("supervisors do not see the contract value or change-order amounts", async () => {
    const forSup = await sq.getSite(supCtx, siteId);
    expect(forSup.commercial).toBe(false);
    expect(forSup.contractAmount).toBeNull();
    expect(forSup.changeOrders).toEqual([]);
    const forOwner = await sq.getSite(ownerCtx, siteId);
    expect(forOwner.contractAmount).toBe("12500000.50");
    expect(forOwner.changeOrders.length).toBeGreaterThan(0);
  });

  it("read-only and data-entry users can view but not change sites", async () => {
    as(readCtx);
    const r = await sites.createSiteAction(site());
    expect(r.ok ? null : r.error.code).toBe("FORBIDDEN");
    as(entryCtx);
    const p = await sites.recordProgressAction({ siteId, asOf: "2026-11-05", progressPct: "45", note: null });
    expect(p.ok ? null : p.error.code).toBe("FORBIDDEN");
  });

  it("site photos: linked files are readable only with access to that site", async () => {
    const up = await uploadFile(supCtx.auth, { purpose: "site-photo", fileName: "slab.png", bytes: PNG_1PX }, info);
    // Before linking, only the uploader can read it.
    await expect(readFile(ownerCtx.auth, up.id)).rejects.toThrow();
    expect((await readFile(supCtx.auth, up.id)).bytes.equals(PNG_1PX)).toBe(true);
    as(otherSupCtx);
    const steal = await sites.linkSiteFileAction({ siteId, attachmentId: up.id, kind: "PHOTO" });
    expect(steal.ok ? null : steal.error.code).toBe("NOT_FOUND");
    as(supCtx);
    await okData(sites.linkSiteFileAction({ siteId, attachmentId: up.id, kind: "PHOTO" }));
    const relink = await sites.linkSiteFileAction({ siteId, attachmentId: up.id, kind: "PHOTO" });
    expect(relink.ok).toBe(false);
    expect((await readFile(ownerCtx.auth, up.id)).bytes.equals(PNG_1PX)).toBe(true);
    await expect(readFile(otherSupCtx.auth, up.id)).rejects.toThrow();
    await expect(readFile(otherOrgCtx.auth, up.id)).rejects.toThrow();
    // Supervisors cannot upload documents (contracts, drawings).
    await expect(uploadFile(supCtx.auth, { purpose: "site-document", fileName: "contract.png", bytes: PNG_1PX }, info)).rejects.toThrow();
    // Archiving hides the file, keeps the row.
    as(ownerCtx);
    await okData(sites.archiveSiteFileAction({ siteId, attachmentId: up.id, reason: "Blurred photo" }));
    await expect(readFile(ownerCtx.auth, up.id)).rejects.toThrow();
    expect(await ownerDb.attachment.count({ where: { id: up.id } })).toBe(1);
  });

  it("the site code cannot change once entries use the site", async () => {
    as(ownerCtx);
    const r = await okData(sites.createSiteAction(site({ code: "S-201" })));
    const d = await sq.getSite(ownerCtx, r.id);
    await okData(sites.updateSiteAction({ id: r.id, version: d.version, data: { ...d.form, code: "S-202" } }));
    // A draft entry line on the site (drafts never touch the books) is enough to lock the code.
    const book = await withTenantTx({ orgId, userId: ownerCtx.auth.userId }, (t) => ensureBusinessBook(t, orgId));
    const acc = await ownerDb.account.create({ data: { organizationId: orgId, bookId: book.id, code: "T-9", name: "Test expense", accountClass: "EXPENSE", groupKey: "admin_overhead" } });
    await ownerDb.voucher.create({ data: { organizationId: orgId, bookId: book.id, voucherType: "PAYMENT", intent: "MONEY_OUT", voucherDate: new Date("2026-11-01T00:00:00Z"), createdById: ownerCtx.auth.userId,
      lines: { create: [{ lineNo: 1, accountId: acc.id, debit: "1.00", siteId: r.id }] } } });
    const d2 = await sq.getSite(ownerCtx, r.id);
    const locked = await sites.updateSiteAction({ id: r.id, version: d2.version, data: { ...d2.form, code: "S-203" } });
    expect(locked.ok ? null : locked.error.messageKey).toBe("site_code_locked");
  });
});

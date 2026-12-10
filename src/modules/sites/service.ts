import "server-only";
import { randomUUID } from "node:crypto";
import type { Tx } from "@/server/db";
import { recordAudit } from "@/server/audit/service";
import { AppError } from "@/server/authz/errors";
import { istDateString } from "@/lib/dates";
import { moneyString } from "@/lib/money";
import type { Actor } from "@/modules/ledger/service";
import { auditBase } from "@/modules/setup/service";
import { canMoveSite, statusNeedsReason, type SiteStatusKey } from "./lifecycle";
import type { SiteData } from "./schemas";

const day = (ymd: string | null) => (ymd ? new Date(`${ymd}T00:00:00.000Z`) : null);
const ymdOf = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

async function loadSite(tx: Tx, orgId: string, id: string) {
  const s = await tx.site.findFirst({ where: { id, organizationId: orgId } });
  if (!s) throw new AppError("NOT_FOUND");
  return s;
}

/** The client must be an active party marked as a client. */
async function checkClient(tx: Tx, orgId: string, partyId: string | null, currentId: string | null = null) {
  if (!partyId || partyId === currentId) return;
  const p = await tx.party.findFirst({ where: { id: partyId, organizationId: orgId } });
  if (!p || !p.isActive) throw new AppError("VALIDATION", "site_client_unknown", { clientPartyId: ["site_client_unknown"] });
  if (!p.kinds.includes("CLIENT")) throw new AppError("VALIDATION", "site_client_not_client", { clientPartyId: ["site_client_not_client"] });
}

/** The supervisor must be an active member of this organization. They are given access to the site. */
async function applySupervisor(tx: Tx, orgId: string, siteId: string, membershipId: string | null) {
  if (!membershipId) return;
  const m = await tx.membership.findFirst({ where: { id: membershipId, organizationId: orgId, isActive: true } });
  if (!m) throw new AppError("VALIDATION", "site_supervisor_unknown", { supervisorMembershipId: ["site_supervisor_unknown"] });
  if (!m.allSites) {
    await tx.membershipSite.upsert({
      where: { membershipId_siteId: { membershipId, siteId } }, update: {},
      create: { organizationId: orgId, membershipId, siteId },
    });
  }
}

function columns(d: SiteData) {
  return {
    code: d.code, name: d.name, nameGu: d.nameGu, clientPartyId: d.clientPartyId, projectType: d.projectType, contractType: d.contractType,
    contractAmount: d.contractAmount, contractDate: day(d.contractDate), startDate: day(d.startDate), expectedEndDate: day(d.expectedEndDate),
    retentionPct: d.retentionPct, addressLine: d.addressLine, city: d.city, district: d.district, state: d.state, pincode: d.pincode,
    latitude: d.latitude, longitude: d.longitude, contactName: d.contactName, contactPhone: d.contactPhone,
    supervisorMembershipId: d.supervisorMembershipId, notes: d.notes,
  };
}

async function assertCodeFree(tx: Tx, orgId: string, code: string, excludeId?: string) {
  const n = await tx.site.count({ where: { organizationId: orgId, code, ...(excludeId ? { id: { not: excludeId } } : {}) } });
  if (n) throw new AppError("CONFLICT", "site_code_taken", { code: ["site_code_taken"] });
}

export async function createSite(tx: Tx, actor: Actor, d: SiteData) {
  await assertCodeFree(tx, actor.orgId, d.code);
  await checkClient(tx, actor.orgId, d.clientPartyId);
  const id = randomUUID();
  await tx.site.create({ data: { id, organizationId: actor.orgId, status: "UPCOMING", createdById: actor.userId, ...columns(d) } });
  await applySupervisor(tx, actor.orgId, id, d.supervisorMembershipId);
  await tx.siteStatusChange.create({ data: { organizationId: actor.orgId, siteId: id, fromStatus: null, toStatus: "UPCOMING", changedById: actor.userId } });
  await recordAudit(tx, {
    ...auditBase(actor), action: "site.create", entity: "site", entityId: id,
    after: { code: d.code, name: d.name, clientPartyId: d.clientPartyId, contractAmount: d.contractAmount, supervisorMembershipId: d.supervisorMembershipId },
  });
  return { id };
}

export async function updateSite(tx: Tx, actor: Actor, input: { id: string; version: number; data: SiteData }) {
  const s = await loadSite(tx, actor.orgId, input.id);
  if (s.version !== input.version) throw new AppError("CONFLICT", "record_changed");
  const d = input.data;
  // The code is how people and old records refer to a site; it can change only while nothing is recorded against it.
  if (d.code !== s.code) {
    await assertCodeFree(tx, actor.orgId, d.code, s.id);
    const used = (await tx.voucherLine.count({ where: { organizationId: actor.orgId, siteId: s.id } })) + (await tx.journalLine.count({ where: { organizationId: actor.orgId, siteId: s.id } }));
    if (used) throw new AppError("CONFLICT", "site_code_locked", { code: ["site_code_locked"] });
  }
  await checkClient(tx, actor.orgId, d.clientPartyId, s.clientPartyId);
  await tx.site.update({ where: { id: s.id }, data: { ...columns(d), version: { increment: 1 } } });
  if (d.supervisorMembershipId !== s.supervisorMembershipId) await applySupervisor(tx, actor.orgId, s.id, d.supervisorMembershipId);
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  const now = columns(d) as Record<string, unknown>;
  for (const [k, v] of Object.entries(now)) {
    const old = (s as Record<string, unknown>)[k];
    const norm = (x: unknown) => (x instanceof Date ? ymdOf(x) : x == null ? null : String(x));
    const a = norm(old);
    const b = norm(v);
    const same = k === "contractAmount" && a && b ? moneyString(a) === moneyString(b) : a === b;
    if (!same) { before[k] = a; after[k] = b; }
  }
  await recordAudit(tx, { ...auditBase(actor), action: "site.update", entity: "site", entityId: s.id, before, after });
  return { id: s.id };
}

export async function changeSiteStatus(tx: Tx, actor: Actor, input: { id: string; version: number; to: SiteStatusKey; reason: string | null; onDate: string | null }) {
  const s = await loadSite(tx, actor.orgId, input.id);
  if (s.version !== input.version) throw new AppError("CONFLICT", "record_changed");
  const from = s.status as SiteStatusKey;
  if (!canMoveSite(from, input.to)) throw new AppError("CONFLICT", "site_status_not_allowed");
  if (statusNeedsReason(from, input.to) && !input.reason) throw new AppError("VALIDATION", "ledger_reason_required", { reason: ["ledger_reason_required"] });
  const today = istDateString(new Date());
  const data: { status: SiteStatusKey; actualEndDate?: Date | null; startDate?: Date } = { status: input.to };
  if (input.to === "COMPLETED") {
    const end = input.onDate ?? today;
    if (s.startDate && end < ymdOf(s.startDate)!) throw new AppError("VALIDATION", "site_end_before_start", { onDate: ["site_end_before_start"] });
    data.actualEndDate = day(end);
  }
  if (from === "COMPLETED") data.actualEndDate = null;
  if (input.to === "ACTIVE" && !s.startDate) data.startDate = day(input.onDate ?? today)!;
  await tx.site.update({ where: { id: s.id }, data: { ...data, version: { increment: 1 } } });
  await tx.siteStatusChange.create({ data: { organizationId: actor.orgId, siteId: s.id, fromStatus: from, toStatus: input.to, reason: input.reason, changedById: actor.userId } });
  await recordAudit(tx, { ...auditBase(actor), action: "site.status", entity: "site", entityId: s.id, before: { status: from }, after: { status: input.to, reason: input.reason } });
}

/** Adds a progress reading (history is kept). The site shows the reading with the latest date. */
export async function recordProgress(tx: Tx, actor: Actor, input: { siteId: string; asOf: string; progressPct: string; note: string | null }) {
  const s = await loadSite(tx, actor.orgId, input.siteId);
  if (input.asOf > istDateString(new Date())) throw new AppError("VALIDATION", "site_future_date", { asOf: ["site_future_date"] });
  await tx.siteProgress.create({ data: { organizationId: actor.orgId, siteId: s.id, asOf: day(input.asOf)!, progressPct: input.progressPct, note: input.note, recordedById: actor.userId } });
  const latest = await tx.siteProgress.findFirst({ where: { organizationId: actor.orgId, siteId: s.id }, orderBy: [{ asOf: "desc" }, { createdAt: "desc" }] });
  await tx.site.update({ where: { id: s.id }, data: { progressPct: latest!.progressPct } });
  await recordAudit(tx, { ...auditBase(actor), action: "site.progress", entity: "site", entityId: s.id, after: { asOf: input.asOf, progressPct: input.progressPct } });
}

export async function saveMilestone(tx: Tx, actor: Actor, input: { id?: string | null; siteId: string; title: string; titleGu: string | null; plannedDate: string | null; doneDate: string | null; status: "PLANNED" | "IN_PROGRESS" | "DONE" | "CANCELLED"; notes: string | null }) {
  await loadSite(tx, actor.orgId, input.siteId);
  const data = { title: input.title, titleGu: input.titleGu, plannedDate: day(input.plannedDate), doneDate: input.status === "DONE" ? day(input.doneDate) : null, status: input.status, notes: input.notes };
  if (input.id) {
    const m = await tx.siteMilestone.findFirst({ where: { id: input.id, organizationId: actor.orgId, siteId: input.siteId } });
    if (!m) throw new AppError("NOT_FOUND");
    await tx.siteMilestone.update({ where: { id: m.id }, data });
    await recordAudit(tx, { ...auditBase(actor), action: "site.milestone.update", entity: "site", entityId: input.siteId, before: { milestoneId: m.id, status: m.status }, after: { milestoneId: m.id, title: input.title, status: input.status } });
    return { id: m.id };
  }
  const sortOrder = await tx.siteMilestone.count({ where: { organizationId: actor.orgId, siteId: input.siteId } });
  const m = await tx.siteMilestone.create({ data: { organizationId: actor.orgId, siteId: input.siteId, sortOrder, ...data } });
  await recordAudit(tx, { ...auditBase(actor), action: "site.milestone.create", entity: "site", entityId: input.siteId, after: { milestoneId: m.id, title: input.title, status: input.status } });
  return { id: m.id };
}

/** Change orders are records only in Phase 2: nothing is billed or posted from them. */
export async function addChangeOrder(tx: Tx, actor: Actor, input: { siteId: string; number: string; description: string; amount: string; reduction: boolean }) {
  await loadSite(tx, actor.orgId, input.siteId);
  const exists = await tx.siteChangeOrder.count({ where: { organizationId: actor.orgId, siteId: input.siteId, number: input.number } });
  if (exists) throw new AppError("CONFLICT", "site_change_order_taken", { number: ["site_change_order_taken"] });
  const amount = input.reduction ? `-${moneyString(input.amount)}` : moneyString(input.amount);
  const co = await tx.siteChangeOrder.create({ data: { organizationId: actor.orgId, siteId: input.siteId, number: input.number, description: input.description, amount, createdById: actor.userId } });
  await recordAudit(tx, { ...auditBase(actor), action: "site.change_order.create", entity: "site", entityId: input.siteId, after: { changeOrderId: co.id, number: input.number, amount } });
  return { id: co.id };
}

export async function decideChangeOrder(tx: Tx, actor: Actor, input: { id: string; status: "APPROVED_BY_CLIENT" | "REJECTED"; decidedOn: string }) {
  const co = await tx.siteChangeOrder.findFirst({ where: { id: input.id, organizationId: actor.orgId } });
  if (!co) throw new AppError("NOT_FOUND");
  if (co.status !== "PROPOSED") throw new AppError("CONFLICT", "site_change_order_decided");
  await tx.siteChangeOrder.update({ where: { id: co.id }, data: { status: input.status, decidedOn: day(input.decidedOn) } });
  await recordAudit(tx, { ...auditBase(actor), action: "site.change_order.decide", entity: "site", entityId: co.siteId, after: { changeOrderId: co.id, status: input.status, decidedOn: input.decidedOn } });
  return { siteId: co.siteId };
}

export const SITE_FILE_PURPOSE = { PHOTO: "site-photo", DOCUMENT: "site-document" } as const;

/** Links a file the user just uploaded to a site. Only the uploader can link it, and only once. */
export async function linkSiteFile(tx: Tx, actor: Actor, input: { siteId: string; attachmentId: string; kind: "PHOTO" | "DOCUMENT" }) {
  await loadSite(tx, actor.orgId, input.siteId);
  const a = await tx.attachment.findFirst({ where: { id: input.attachmentId, organizationId: actor.orgId, deletedAt: null } });
  if (!a || a.uploadedById !== actor.userId || a.ownerType || a.purpose !== SITE_FILE_PURPOSE[input.kind]) throw new AppError("NOT_FOUND");
  await tx.attachment.update({ where: { id: a.id }, data: { ownerType: "site", ownerId: input.siteId } });
  await recordAudit(tx, { ...auditBase(actor), action: "site.file.link", entity: "site", entityId: input.siteId, after: { attachmentId: a.id, kind: input.kind, fileName: a.fileName } });
}

/** Hides a site file (kept in storage and in the audit trail). */
export async function archiveSiteFile(tx: Tx, actor: Actor, input: { siteId: string; attachmentId: string; reason: string }) {
  const a = await tx.attachment.findFirst({ where: { id: input.attachmentId, organizationId: actor.orgId, ownerType: "site", ownerId: input.siteId, deletedAt: null } });
  if (!a) throw new AppError("NOT_FOUND");
  await tx.attachment.update({ where: { id: a.id }, data: { deletedAt: new Date() } });
  await recordAudit(tx, { ...auditBase(actor), action: "site.file.archive", entity: "site", entityId: input.siteId, after: { attachmentId: a.id, reason: input.reason } });
}

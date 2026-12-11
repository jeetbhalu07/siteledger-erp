import "server-only";
import type { Tx } from "@/server/db";
import { AppError } from "@/server/authz/errors";
import { recordAudit } from "@/server/audit/service";
import { MAX_ENTRY_DOCUMENTS } from "@/server/files/purposes";
import type { Actor } from "@/modules/ledger/service";

/**
 * Bills and receipts attached to an entry (P2-M6). A file is uploaded first (encrypted, metadata removed, unlinked and
 * visible only to its uploader), then linked here to an entry the user can see. Documents can be removed only while
 * the entry is a draft; once it is sent, approved or recorded its documents are kept (DB trigger as well).
 * Nothing here changes money: attaching a document never touches the ledger.
 */

export const ENTRY_DOCUMENT = "entry-document";

const auditBase = (a: Actor) => ({ orgId: a.orgId, actorUserId: a.userId, ip: a.ip, userAgent: a.userAgent, requestId: a.requestId });

async function lockedVoucher(tx: Tx, orgId: string, voucherId: string) {
  await tx.$queryRaw`SELECT id FROM voucher WHERE organization_id = ${orgId}::uuid AND id = ${voucherId}::uuid FOR UPDATE`;
  const v = await tx.voucher.findFirst({ where: { id: voucherId, organizationId: orgId }, select: { id: true, status: true } });
  if (!v) throw new AppError("NOT_FOUND");
  return v;
}

/** Links files the actor uploaded to an entry. Allowed on drafts, entries waiting for approval and recorded entries. */
export async function linkEntryDocuments(tx: Tx, actor: Actor, input: { voucherId: string; attachmentIds: string[] }) {
  const v = await lockedVoucher(tx, actor.orgId, input.voucherId);
  if (v.status === "CANCELLED" || v.status === "REVERSED") throw new AppError("CONFLICT", "attachment_entry_closed");
  const ids = [...new Set(input.attachmentIds)];
  const files = await tx.attachment.findMany({
    where: { id: { in: ids }, organizationId: actor.orgId, purpose: ENTRY_DOCUMENT, uploadedById: actor.userId, ownerType: null, deletedAt: null },
    select: { id: true, fileName: true, mime: true, size: true, sha256: true },
  });
  // Someone else's file, an already linked file or another purpose are all "not found" (ids are not confirmed).
  if (files.length !== ids.length) throw new AppError("NOT_FOUND");
  const existing = await countEntryDocuments(tx, actor.orgId, v.id);
  if (existing + files.length > MAX_ENTRY_DOCUMENTS) throw new AppError("VALIDATION", "attachment_too_many");
  for (const f of files) {
    await tx.attachment.update({ where: { id: f.id }, data: { ownerType: "voucher", ownerId: v.id } });
    await recordAudit(tx, {
      ...auditBase(actor), action: "voucher.attach", entity: "voucher", entityId: v.id,
      after: { attachmentId: f.id, fileName: f.fileName, mime: f.mime, size: f.size, sha256: f.sha256 },
    });
  }
  return files.length;
}

/** Removes a document from a draft entry (kept in storage, marked deleted, audited with the reason). */
export async function removeEntryDocument(tx: Tx, actor: Actor, input: { voucherId: string; attachmentId: string; reason: string }) {
  const v = await lockedVoucher(tx, actor.orgId, input.voucherId);
  if (v.status !== "DRAFT") throw new AppError("CONFLICT", "attachment_entry_not_draft");
  const f = await tx.attachment.findFirst({
    where: { id: input.attachmentId, organizationId: actor.orgId, purpose: ENTRY_DOCUMENT, ownerType: "voucher", ownerId: v.id, deletedAt: null },
  });
  if (!f) throw new AppError("NOT_FOUND");
  await tx.attachment.update({ where: { id: f.id }, data: { deletedAt: new Date() } });
  await recordAudit(tx, {
    ...auditBase(actor), action: "voucher.detach", entity: "voucher", entityId: v.id,
    before: { attachmentId: f.id, fileName: f.fileName, sha256: f.sha256 }, after: { reason: input.reason },
  });
}

export async function countEntryDocuments(tx: Tx, orgId: string, voucherId: string) {
  return tx.attachment.count({ where: { organizationId: orgId, purpose: ENTRY_DOCUMENT, ownerType: "voucher", ownerId: voucherId, deletedAt: null } });
}

export async function listEntryDocuments(tx: Tx, orgId: string, voucherId: string) {
  const rows = await tx.attachment.findMany({
    where: { organizationId: orgId, purpose: ENTRY_DOCUMENT, ownerType: "voucher", ownerId: voucherId, deletedAt: null },
    orderBy: { createdAt: "asc" },
    select: { id: true, fileName: true, mime: true, size: true, takenAt: true, createdAt: true, uploadedById: true },
  });
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
}

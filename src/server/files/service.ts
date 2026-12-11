import "server-only";
import { randomUUID } from "node:crypto";
import { withTenantTx } from "../db";
import { AppError } from "../authz/errors";
import { authorize, can, canAccessSite, type AuthContext } from "../authz/authorize";
import { recordAudit } from "../audit/service";
import { decryptBytes, encryptBytes, sha256Hex } from "../security/crypto";
import type { RequestInfo } from "../security/request-info";
import { voucherScope } from "@/modules/vouchers/scope";
import { FILE_PURPOSES, IMAGE_LIMITS, isCashScoped, isFilePurpose, isSiteScoped, isVoucherScoped } from "./purposes";
import { canSeeMoneyAccount } from "@/modules/cash/access";
import { MalformedImage, stripImageMetadata, type CleanResult } from "./metadata";
import { sniffMime } from "./sniff";
import { storage } from "./storage";

function fileContext(attachmentId: string) {
  return `file:${attachmentId}`;
}

function safeFileName(name: string): string {
  const cleaned = name.normalize("NFC").replace(/[\\/:*?"<>|\u0000-\u001f]/gu, "_").trim();
  return (cleaned || "file").slice(0, 150);
}

/** `clientKey` (Package 5, ADR-0041): an id chosen by the browser so that a repeated upload returns the same file. */
export type UploadInput = { purpose: string; fileName: string; bytes: Buffer; clientKey?: string | null };

type Uploaded = { id: string; mime: string; size: number; fileName: string };

/** The file already stored under this upload id, if it is the caller's own; someone else's id is refused. */
async function priorUpload(auth: AuthContext, clientKey: string): Promise<Uploaded | null> {
  const prior = await withTenantTx({ orgId: auth.orgId, userId: auth.userId }, (tx) =>
    tx.attachment.findFirst({ where: { organizationId: auth.orgId, clientKey }, select: { id: true, mime: true, size: true, fileName: true, uploadedById: true, deletedAt: true } }));
  if (!prior) return null;
  if (prior.uploadedById !== auth.userId || prior.deletedAt) throw new AppError("CONFLICT", "files.keyConflict");
  return { id: prior.id, mime: prior.mime, size: prior.size, fileName: prior.fileName };
}

const isUniqueViolation = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";

/** Validates (permission, size, real type), encrypts, stores and records an attachment. */
export async function uploadFile(auth: AuthContext, input: UploadInput, info: RequestInfo) {
  if (!isFilePurpose(input.purpose)) throw new AppError("VALIDATION", "files.badType");
  const rule = FILE_PURPOSES[input.purpose];
  authorize(auth, rule.upload);
  if (input.clientKey) {
    const prior = await priorUpload(auth, input.clientKey);
    if (prior) return prior;
  }
  if (input.bytes.length === 0 || input.bytes.length > rule.maxBytes) throw new AppError("VALIDATION", "files.tooLarge");
  const mime = sniffMime(input.bytes);
  if (!mime || !(rule.types as readonly string[]).includes(mime)) throw new AppError("VALIDATION", "files.badType");
  // Location (GPS), camera and other personal metadata is removed from every image; PDFs are kept as the original.
  let clean: CleanResult;
  try {
    clean = stripImageMetadata(input.bytes, mime);
  } catch (e) {
    if (e instanceof MalformedImage) throw new AppError("VALIDATION", "files.badType");
    throw e;
  }
  if (clean.width !== null && clean.height !== null
    && (clean.width > IMAGE_LIMITS.maxSide || clean.height > IMAGE_LIMITS.maxSide || clean.width * clean.height > IMAGE_LIMITS.maxPixels)) {
    throw new AppError("VALIDATION", "files.tooManyPixels");
  }
  const bytes = clean.bytes;

  const id = randomUUID();
  const key = `org-${auth.orgId}/${input.purpose}/${id}`;
  await storage().put(key, encryptBytes(bytes, fileContext(id)));
  try {
    return await withTenantTx({ orgId: auth.orgId, userId: auth.userId }, async (tx) => {
      const attachment = await tx.attachment.create({
        data: {
          id, organizationId: auth.orgId, purpose: input.purpose, storageKey: key,
          fileName: safeFileName(input.fileName), mime, size: bytes.length,
          sha256: sha256Hex(bytes), uploadedById: auth.userId, takenAt: clean.takenAt, clientKey: input.clientKey ?? null,
        },
      });
      await recordAudit(tx, {
        orgId: auth.orgId, actorUserId: auth.userId, action: "file.upload", entity: "attachment", entityId: id,
        after: { purpose: input.purpose, mime, size: bytes.length, sha256: attachment.sha256, metadataRemoved: bytes.length !== input.bytes.length, width: clean.width, height: clean.height },
        ip: info.ip, userAgent: info.userAgent, requestId: info.requestId,
      });
      return { id, mime, size: attachment.size, fileName: attachment.fileName };
    });
  } catch (e) {
    await storage().delete(key).catch(() => undefined);
    // Two uploads with the same id at once: the second finds the first one's file.
    if (input.clientKey && isUniqueViolation(e)) {
      const prior = await priorUpload(auth, input.clientKey);
      if (prior) return prior;
    }
    throw e;
  }
}

/** Returns the decrypted file if the caller's organization owns it and the purpose allows reading. */
export async function readFile(auth: AuthContext, attachmentId: string, info?: RequestInfo) {
  const attachment = await withTenantTx({ orgId: auth.orgId, userId: auth.userId }, async (tx) => {
    const a = await tx.attachment.findFirst({ where: { id: attachmentId, organizationId: auth.orgId, deletedAt: null } });
    if (!a || !isFilePurpose(a.purpose)) throw new AppError("NOT_FOUND");
    const readPermission = FILE_PURPOSES[a.purpose].read;
    if (readPermission && !can(auth, readPermission)) throw new AppError("NOT_FOUND");
    if (isSiteScoped(a.purpose)) {
      // Linked: only people with access to that site. Not yet linked: only the person who uploaded it.
      const linked = a.ownerType === "site" && a.ownerId;
      if (linked ? !canAccessSite(auth, a.ownerId!) : a.uploadedById !== auth.userId) throw new AppError("NOT_FOUND");
    }
    if (isCashScoped(a.purpose)) {
      // Linked: only people who can see that cash account. Not yet linked: only the uploader.
      if (a.ownerType === "cash_day_close" && a.ownerId) {
        const c = await tx.cashDayClose.findFirst({ where: { id: a.ownerId, organizationId: auth.orgId }, include: { account: { select: { custodianMembershipId: true } } } });
        if (!c || !canSeeMoneyAccount(auth, c.account)) throw new AppError("NOT_FOUND");
      } else if (a.uploadedById !== auth.userId) throw new AppError("NOT_FOUND");
      await recordAudit(tx, {
        orgId: auth.orgId, actorUserId: auth.userId, action: "file.download", entity: "attachment", entityId: a.id,
        after: { ownerType: a.ownerType, ownerId: a.ownerId }, ip: info?.ip, userAgent: info?.userAgent, requestId: info?.requestId,
      });
    }
    if (isVoucherScoped(a.purpose)) {
      // Linked: only people who can see that entry (same rule as the entry itself). Not yet linked: only the uploader.
      if (a.ownerType === "voucher" && a.ownerId) {
        const n = await tx.voucher.count({ where: { id: a.ownerId, organizationId: auth.orgId, ...voucherScope(auth) } });
        if (!n) throw new AppError("NOT_FOUND");
      } else if (a.uploadedById !== auth.userId) throw new AppError("NOT_FOUND");
      await recordAudit(tx, {
        orgId: auth.orgId, actorUserId: auth.userId, action: "file.download", entity: "attachment", entityId: a.id,
        after: { ownerType: a.ownerType, ownerId: a.ownerId }, ip: info?.ip, userAgent: info?.userAgent, requestId: info?.requestId,
      });
    }
    return a;
  });
  const bytes = decryptBytes(await storage().get(attachment.storageKey), fileContext(attachment.id));
  if (sha256Hex(bytes) !== attachment.sha256) throw new AppError("INTERNAL");
  return { bytes, mime: attachment.mime, fileName: attachment.fileName };
}

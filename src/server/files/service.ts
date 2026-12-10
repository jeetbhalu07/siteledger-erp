import "server-only";
import { randomUUID } from "node:crypto";
import { withTenantTx } from "../db";
import { AppError } from "../authz/errors";
import { authorize, can, canAccessSite, type AuthContext } from "../authz/authorize";
import { recordAudit } from "../audit/service";
import { decryptBytes, encryptBytes, sha256Hex } from "../security/crypto";
import type { RequestInfo } from "../security/request-info";
import { FILE_PURPOSES, isFilePurpose, isSiteScoped } from "./purposes";
import { sniffMime } from "./sniff";
import { storage } from "./storage";

function fileContext(attachmentId: string) {
  return `file:${attachmentId}`;
}

function safeFileName(name: string): string {
  const cleaned = name.normalize("NFC").replace(/[\\/:*?"<>|\u0000-\u001f]/gu, "_").trim();
  return (cleaned || "file").slice(0, 150);
}

export type UploadInput = { purpose: string; fileName: string; bytes: Buffer };

/** Validates (permission, size, real type), encrypts, stores and records an attachment. */
export async function uploadFile(auth: AuthContext, input: UploadInput, info: RequestInfo) {
  if (!isFilePurpose(input.purpose)) throw new AppError("VALIDATION", "files.badType");
  const rule = FILE_PURPOSES[input.purpose];
  authorize(auth, rule.upload);
  if (input.bytes.length === 0 || input.bytes.length > rule.maxBytes) throw new AppError("VALIDATION", "files.tooLarge");
  const mime = sniffMime(input.bytes);
  if (!mime || !(rule.types as readonly string[]).includes(mime)) throw new AppError("VALIDATION", "files.badType");

  const id = randomUUID();
  const key = `org-${auth.orgId}/${input.purpose}/${id}`;
  await storage().put(key, encryptBytes(input.bytes, fileContext(id)));
  try {
    return await withTenantTx({ orgId: auth.orgId, userId: auth.userId }, async (tx) => {
      const attachment = await tx.attachment.create({
        data: {
          id, organizationId: auth.orgId, purpose: input.purpose, storageKey: key,
          fileName: safeFileName(input.fileName), mime, size: input.bytes.length,
          sha256: sha256Hex(input.bytes), uploadedById: auth.userId,
        },
      });
      await recordAudit(tx, {
        orgId: auth.orgId, actorUserId: auth.userId, action: "file.upload", entity: "attachment", entityId: id,
        after: { purpose: input.purpose, mime, size: input.bytes.length, sha256: attachment.sha256 },
        ip: info.ip, userAgent: info.userAgent, requestId: info.requestId,
      });
      return { id, mime, size: attachment.size, fileName: attachment.fileName };
    });
  } catch (e) {
    await storage().delete(key).catch(() => undefined);
    throw e;
  }
}

/** Returns the decrypted file if the caller's organization owns it and the purpose allows reading. */
export async function readFile(auth: AuthContext, attachmentId: string) {
  const attachment = await withTenantTx({ orgId: auth.orgId, userId: auth.userId }, (tx) =>
    tx.attachment.findFirst({ where: { id: attachmentId, organizationId: auth.orgId, deletedAt: null } }),
  );
  if (!attachment || !isFilePurpose(attachment.purpose)) throw new AppError("NOT_FOUND");
  const readPermission = FILE_PURPOSES[attachment.purpose].read;
  if (readPermission && !can(auth, readPermission)) throw new AppError("NOT_FOUND");
  if (isSiteScoped(attachment.purpose)) {
    // Linked: only people with access to that site. Not yet linked: only the person who uploaded it.
    const linked = attachment.ownerType === "site" && attachment.ownerId;
    if (linked ? !canAccessSite(auth, attachment.ownerId!) : attachment.uploadedById !== auth.userId) throw new AppError("NOT_FOUND");
  }
  const bytes = decryptBytes(await storage().get(attachment.storageKey), fileContext(attachment.id));
  if (sha256Hex(bytes) !== attachment.sha256) throw new AppError("INTERNAL");
  return { bytes, mime: attachment.mime, fileName: attachment.fileName };
}

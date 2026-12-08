"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/server/actions/define-action";
import { recordAudit } from "@/server/audit/service";
import { AppError } from "@/server/authz/errors";
import { setLogoSchema, updateOrganizationSchema } from "./schemas";

export const updateOrganizationAction = defineAction(
  { schema: updateOrganizationSchema, permission: "org.settings.manage" },
  async (input, { tx, auth, info }) => {
    const before = await tx.organization.findUniqueOrThrow({
      where: { id: auth.orgId },
      select: { name: true, nameGu: true, defaultLocale: true },
    });
    const after = await tx.organization.update({
      where: { id: auth.orgId },
      data: { name: input.name, nameGu: input.nameGu, defaultLocale: input.defaultLocale },
      select: { name: true, nameGu: true, defaultLocale: true },
    });
    await recordAudit(tx, {
      orgId: auth.orgId, actorUserId: auth.userId, action: "org.update", entity: "organization", entityId: auth.orgId,
      before, after, ip: info.ip, userAgent: info.userAgent, requestId: info.requestId,
    });
    revalidatePath("/", "layout");
    return after;
  },
);

export const setOrganizationLogoAction = defineAction(
  { schema: setLogoSchema, permission: "org.settings.manage" },
  async ({ attachmentId }, { tx, auth, info }) => {
    if (attachmentId) {
      const file = await tx.attachment.findFirst({
        where: { id: attachmentId, organizationId: auth.orgId, purpose: "org-logo", deletedAt: null, uploadedById: auth.userId },
        select: { id: true },
      });
      if (!file) throw new AppError("NOT_FOUND");
    }
    const before = await tx.organization.findUniqueOrThrow({ where: { id: auth.orgId }, select: { logoAttachmentId: true } });
    await tx.organization.update({ where: { id: auth.orgId }, data: { logoAttachmentId: attachmentId } });
    if (before.logoAttachmentId && before.logoAttachmentId !== attachmentId) {
      // Soft delete only: the encrypted object stays until the retention clean-up.
      await tx.attachment.update({ where: { id: before.logoAttachmentId }, data: { deletedAt: new Date() } });
    }
    if (attachmentId) {
      await tx.attachment.update({ where: { id: attachmentId }, data: { ownerType: "organization", ownerId: auth.orgId } });
    }
    await recordAudit(tx, {
      orgId: auth.orgId, actorUserId: auth.userId, action: "org.logo", entity: "organization", entityId: auth.orgId,
      before, after: { logoAttachmentId: attachmentId }, ip: info.ip, userAgent: info.userAgent, requestId: info.requestId,
    });
    revalidatePath("/", "layout");
    return { attachmentId };
  },
);

import "server-only";
import { tenantDb } from "@/server/db";
import type { RequestContext } from "@/server/auth/session";

export async function getOrganization(ctx: RequestContext) {
  const db = tenantDb({ orgId: ctx.auth.orgId, userId: ctx.auth.userId });
  return db.organization.findUniqueOrThrow({
    where: { id: ctx.auth.orgId },
    select: { id: true, slug: true, name: true, nameGu: true, defaultLocale: true, timezone: true, logoAttachmentId: true, createdAt: true },
  });
}

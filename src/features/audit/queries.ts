import "server-only";
import { db, tenantDb } from "@/server/db";
import { authorize } from "@/server/authz/authorize";
import type { RequestContext } from "@/server/auth/session";
import type { Prisma } from "@/generated/prisma/client";
import type { AuditFilter } from "./schemas";

export const AUDIT_PAGE_SIZE = 50;

/** IST calendar day → instant range. */
function dayStart(d: string) {
  return new Date(`${d}T00:00:00+05:30`);
}
function dayEnd(d: string) {
  return new Date(dayStart(d).getTime() + 86_400_000);
}

export async function listAudit(ctx: RequestContext, filter: AuditFilter) {
  authorize(ctx.auth, "audit.read");
  const tdb = tenantDb({ orgId: ctx.auth.orgId, userId: ctx.auth.userId });
  const page = filter.page ?? 1;
  const where: Prisma.AuditLogWhereInput = {
    organizationId: ctx.auth.orgId,
    ...(filter.action ? { action: filter.action } : {}),
    ...(filter.from || filter.to
      ? { at: { ...(filter.from ? { gte: dayStart(filter.from) } : {}), ...(filter.to ? { lt: dayEnd(filter.to) } : {}) } }
      : {}),
  };
  const [total, rows] = await Promise.all([
    tdb.auditLog.count({ where }),
    tdb.auditLog.findMany({
      where,
      orderBy: { seq: "desc" },
      skip: (page - 1) * AUDIT_PAGE_SIZE,
      take: AUDIT_PAGE_SIZE,
      select: { id: true, seq: true, at: true, actorUserId: true, action: true, entity: true, entityId: true, before: true, after: true, ip: true },
    }),
  ]);
  const actorIds = [...new Set(rows.map((r) => r.actorUserId).filter((x): x is string => !!x))];
  const actors = actorIds.length
    ? await db.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true } })
    : [];
  const names = new Map(actors.map((a) => [a.id, a.name]));
  return {
    total,
    page,
    pages: Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE)),
    rows: rows.map((r) => ({
      ...r,
      id: r.id.toString(),
      seq: r.seq.toString(),
      actorName: r.actorUserId ? (names.get(r.actorUserId) ?? null) : null,
    })),
  };
}

export async function listAuditActions(ctx: RequestContext): Promise<string[]> {
  authorize(ctx.auth, "audit.read");
  const tdb = tenantDb({ orgId: ctx.auth.orgId, userId: ctx.auth.userId });
  const rows = await tdb.auditLog.groupBy({ by: ["action"], where: { organizationId: ctx.auth.orgId }, orderBy: { action: "asc" } });
  return rows.map((r) => r.action);
}

/** The signed-in user's own recent activity in this organization (for the home page). */
export async function listMyRecentActivity(ctx: RequestContext, take = 5) {
  const tdb = tenantDb({ orgId: ctx.auth.orgId, userId: ctx.auth.userId });
  return tdb.auditLog.findMany({
    where: { organizationId: ctx.auth.orgId, actorUserId: ctx.auth.userId },
    orderBy: { seq: "desc" },
    take,
    select: { seq: true, at: true, action: true },
  });
}

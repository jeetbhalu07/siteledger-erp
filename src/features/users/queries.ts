import "server-only";
import { tenantDb } from "@/server/db";
import { authorize } from "@/server/authz/authorize";
import type { RequestContext } from "@/server/auth/session";
import type { Prisma } from "@/generated/prisma/client";

export const USERS_PAGE_SIZE = 25;

export async function listMembers(ctx: RequestContext, params: { q?: string; page?: number }) {
  authorize(ctx.auth, "users.read");
  const db = tenantDb({ orgId: ctx.auth.orgId, userId: ctx.auth.userId });
  const page = Math.max(1, params.page ?? 1);
  const q = params.q?.trim().slice(0, 100);
  const where: Prisma.MembershipWhereInput = {
    organizationId: ctx.auth.orgId,
    ...(q ? { user: { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] } } : {}),
  };
  const [total, rows] = await Promise.all([
    db.membership.count({ where }),
    db.membership.findMany({
      where,
      orderBy: [{ isActive: "desc" }, { user: { name: "asc" } }],
      skip: (page - 1) * USERS_PAGE_SIZE,
      take: USERS_PAGE_SIZE,
      select: {
        id: true, isActive: true, allSites: true,
        user: { select: { id: true, name: true, email: true, phone: true, lastLoginAt: true, totpEnabledAt: true } },
        roles: { select: { role: { select: { key: true, name: true, nameGu: true } } } },
      },
    }),
  ]);
  return { total, page, pages: Math.max(1, Math.ceil(total / USERS_PAGE_SIZE)), rows };
}

export async function getMember(ctx: RequestContext, membershipId: string) {
  authorize(ctx.auth, "users.read");
  const db = tenantDb({ orgId: ctx.auth.orgId, userId: ctx.auth.userId });
  return db.membership.findFirst({
    where: { id: membershipId, organizationId: ctx.auth.orgId },
    select: {
      id: true, isActive: true, allSites: true, createdAt: true,
      user: { select: { id: true, name: true, email: true, phone: true, lastLoginAt: true, totpEnabledAt: true, mustChangePassword: true } },
      roles: { select: { role: { select: { key: true, name: true, nameGu: true } } } },
      sites: { select: { siteId: true } },
    },
  });
}

export async function listRoles(ctx: RequestContext) {
  authorize(ctx.auth, "roles.read");
  const db = tenantDb({ orgId: ctx.auth.orgId, userId: ctx.auth.userId });
  return db.role.findMany({
    where: { organizationId: ctx.auth.orgId },
    orderBy: [{ isSystem: "desc" }, { createdAt: "asc" }],
    select: {
      id: true, key: true, name: true, nameGu: true, isSystem: true, requiresMfa: true,
      permissions: { select: { permission: true } },
      _count: { select: { memberships: true } },
    },
  });
}

/** Role choices for the user forms (requires users.manage, not roles.read). */
export async function listAssignableRoles(ctx: RequestContext) {
  authorize(ctx.auth, "users.manage");
  const db = tenantDb({ orgId: ctx.auth.orgId, userId: ctx.auth.userId });
  return db.role.findMany({
    where: { organizationId: ctx.auth.orgId },
    orderBy: [{ isSystem: "desc" }, { createdAt: "asc" }],
    select: { key: true, name: true, nameGu: true, requiresMfa: true },
  });
}

export async function listSitesForAccess(ctx: RequestContext) {
  authorize(ctx.auth, "users.manage");
  const db = tenantDb({ orgId: ctx.auth.orgId, userId: ctx.auth.userId });
  return db.site.findMany({ where: { organizationId: ctx.auth.orgId }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } });
}

export async function countActiveMembers(ctx: RequestContext) {
  const db = tenantDb({ orgId: ctx.auth.orgId, userId: ctx.auth.userId });
  return db.membership.count({ where: { organizationId: ctx.auth.orgId, isActive: true } });
}

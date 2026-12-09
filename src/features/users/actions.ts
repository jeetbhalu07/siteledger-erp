"use server";

import { z } from "zod";
import { defineAction, type ActionContext } from "@/server/actions/define-action";
import { AppError } from "@/server/authz/errors";
import { recordAudit } from "@/server/audit/service";
import { hashPassword } from "@/server/security/password";
import { randomToken } from "@/server/security/crypto";
import { createUserSchema, updateMembershipSchema } from "./schemas";
import type { Tx } from "@/server/db";

function audit(ctx: ActionContext, action: string, entityId: string, extra: { before?: unknown; after?: unknown }) {
  return recordAudit(ctx.tx, {
    orgId: ctx.auth.orgId, actorUserId: ctx.auth.userId, action, entity: "membership", entityId,
    before: extra.before, after: extra.after, ip: ctx.info.ip, userAgent: ctx.info.userAgent, requestId: ctx.info.requestId,
  });
}

/** Unpredictable, readable temporary password (shown once to the administrator). */
function temporaryPassword(): string {
  const raw = randomToken(12).replace(/[^a-zA-Z0-9]/gu, "").slice(0, 12).padEnd(12, "7");
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

async function resolveRoles(tx: Tx, orgId: string, keys: string[]) {
  const roles = await tx.role.findMany({ where: { organizationId: orgId, key: { in: keys } } });
  if (roles.length !== new Set(keys).size) throw new AppError("VALIDATION", "users.chooseRoles", { roleKeys: ["users.chooseRoles"] });
  return roles;
}

async function activeSuperAdminCount(tx: Tx, orgId: string, excludingMembershipId: string) {
  return tx.membership.count({
    where: {
      organizationId: orgId, isActive: true, id: { not: excludingMembershipId },
      roles: { some: { role: { key: "super_admin" } } },
    },
  });
}

function assertNotSelf(ctx: ActionContext, membershipId: string) {
  if (membershipId === ctx.auth.membershipId) throw new AppError("FORBIDDEN", "users.cannotChangeSelf");
}

export const createUserAction = defineAction(
  { schema: createUserSchema, permission: "users.manage", stepUp: true },
  async (input, ctx) => {
    const roles = await resolveRoles(ctx.tx, ctx.auth.orgId, input.roleKeys);
    const existing = await ctx.tx.user.findUnique({ where: { email: input.email } });
    if (existing) {
      const already = await ctx.tx.membership.findUnique({
        where: { organizationId_userId: { organizationId: ctx.auth.orgId, userId: existing.id } },
      });
      if (already) throw new AppError("CONFLICT", "users.emailTaken", { email: ["users.emailTaken"] });
    }
    if (!existing && input.phone) {
      const phoneOwner = await ctx.tx.user.findUnique({ where: { phone: input.phone }, select: { id: true } });
      if (phoneOwner) throw new AppError("CONFLICT", "users.phoneTaken", { phone: ["users.phoneTaken"] });
    }
    const tempPassword = existing ? null : temporaryPassword();
    const user =
      existing ??
      (await ctx.tx.user.create({
        data: {
          name: input.name, email: input.email, phone: input.phone || null,
          passwordHash: await hashPassword(tempPassword!), mustChangePassword: true,
        },
      }));
    const membership = await ctx.tx.membership.create({
      data: {
        organizationId: ctx.auth.orgId, userId: user.id, allSites: input.allSites,
        roles: { create: roles.map((r) => ({ organizationId: ctx.auth.orgId, roleId: r.id })) },
      },
    });
    await audit(ctx, existing ? "membership.create" : "user.create", membership.id, {
      after: { userId: user.id, email: user.email, name: user.name, roles: input.roleKeys, allSites: input.allSites },
    });
    return { membershipId: membership.id, existingAccount: !!existing, tempPassword, name: user.name };
  },
);

export const updateMembershipAction = defineAction(
  { schema: updateMembershipSchema, permission: "users.manage", stepUp: true },
  async (input, ctx) => {
    assertNotSelf(ctx, input.membershipId);
    const current = await ctx.tx.membership.findFirst({
      where: { id: input.membershipId, organizationId: ctx.auth.orgId },
      include: { roles: { include: { role: true } } },
    });
    if (!current) throw new AppError("NOT_FOUND");
    const roles = await resolveRoles(ctx.tx, ctx.auth.orgId, input.roleKeys);
    const wasSuper = current.roles.some((r) => r.role.key === "super_admin");
    if (wasSuper && !input.roleKeys.includes("super_admin") && (await activeSuperAdminCount(ctx.tx, ctx.auth.orgId, current.id)) === 0) {
      throw new AppError("CONFLICT", "users.lastAdmin");
    }
    await ctx.tx.membershipRole.deleteMany({ where: { membershipId: current.id } });
    await ctx.tx.membershipRole.createMany({
      data: roles.map((r) => ({ organizationId: ctx.auth.orgId, membershipId: current.id, roleId: r.id })),
    });
    await ctx.tx.membership.update({ where: { id: current.id }, data: { allSites: input.allSites } });
    await audit(ctx, "membership.update", current.id, {
      before: { roles: current.roles.map((r) => r.role.key), allSites: current.allSites },
      after: { roles: input.roleKeys, allSites: input.allSites },
    });
    return null;
  },
);

export const setMembershipActiveAction = defineAction(
  { schema: z.object({ membershipId: z.uuid(), active: z.boolean() }), permission: "users.manage" },
  async (input, ctx) => {
    assertNotSelf(ctx, input.membershipId);
    const m = await ctx.tx.membership.findFirst({
      where: { id: input.membershipId, organizationId: ctx.auth.orgId },
      include: { roles: { include: { role: true } } },
    });
    if (!m) throw new AppError("NOT_FOUND");
    if (!input.active && m.roles.some((r) => r.role.key === "super_admin") && (await activeSuperAdminCount(ctx.tx, ctx.auth.orgId, m.id)) === 0) {
      throw new AppError("CONFLICT", "users.lastAdmin");
    }
    await ctx.tx.membership.update({ where: { id: m.id }, data: { isActive: input.active } });
    if (!input.active) {
      await ctx.tx.session.updateMany({
        where: { userId: m.userId, activeOrgId: ctx.auth.orgId, revokedAt: null },
        data: { revokedAt: new Date(), revokedReason: "membership_deactivated" },
      });
    }
    await audit(ctx, input.active ? "membership.activate" : "membership.deactivate", m.id, {
      before: { isActive: m.isActive }, after: { isActive: input.active },
    });
    return null;
  },
);

export const resetPasswordAction = defineAction(
  { schema: z.object({ membershipId: z.uuid() }), permission: "users.manage", stepUp: true },
  async (input, ctx) => {
    assertNotSelf(ctx, input.membershipId);
    const m = await ctx.tx.membership.findFirst({ where: { id: input.membershipId, organizationId: ctx.auth.orgId }, include: { user: true } });
    if (!m) throw new AppError("NOT_FOUND");
    const rows = await ctx.tx.$queryRaw<{ n: number | bigint }[]>`SELECT user_membership_count(${m.userId}::uuid) AS n`;
    // Fail closed: if the count is unavailable, treat the account as shared.
    if (rows[0] === undefined || Number(rows[0].n) > 1) throw new AppError("FORBIDDEN", "users.sharedAccount");
    const tempPassword = temporaryPassword();
    await ctx.tx.user.update({
      where: { id: m.userId },
      data: { passwordHash: await hashPassword(tempPassword), mustChangePassword: true, passwordChangedAt: new Date(), failedLoginCount: 0, lockedUntil: null },
    });
    await ctx.tx.session.updateMany({ where: { userId: m.userId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: "admin_password_reset" } });
    await audit(ctx, "user.password.reset", m.id, { after: { userId: m.userId } });
    return { tempPassword, name: m.user.name };
  },
);

export const setMembershipSitesAction = defineAction(
  { schema: z.object({ membershipId: z.uuid(), siteIds: z.array(z.uuid()).max(500) }), permission: "users.manage" },
  async (input, ctx) => {
    const m = await ctx.tx.membership.findFirst({ where: { id: input.membershipId, organizationId: ctx.auth.orgId }, include: { sites: true } });
    if (!m) throw new AppError("NOT_FOUND");
    const unique = [...new Set(input.siteIds)];
    const found = await ctx.tx.site.count({ where: { organizationId: ctx.auth.orgId, id: { in: unique } } });
    if (found !== unique.length) throw new AppError("VALIDATION");
    await ctx.tx.membershipSite.deleteMany({ where: { membershipId: m.id } });
    await ctx.tx.membershipSite.createMany({ data: unique.map((siteId) => ({ organizationId: ctx.auth.orgId, membershipId: m.id, siteId })) });
    await audit(ctx, "membership.sites", m.id, { before: { siteIds: m.sites.map((s) => s.siteId) }, after: { siteIds: unique } });
    return null;
  },
);

export const searchPeopleAction = defineAction(
  { schema: z.object({ q: z.string().trim().min(1).max(100) }), permission: "users.read" },
  async (input, ctx) => {
    const rows = await ctx.tx.membership.findMany({
      where: {
        organizationId: ctx.auth.orgId,
        user: { OR: [{ name: { contains: input.q, mode: "insensitive" } }, { email: { contains: input.q, mode: "insensitive" } }] },
      },
      take: 8,
      orderBy: { user: { name: "asc" } },
      select: { id: true, user: { select: { name: true, email: true } } },
    });
    return rows.map((r) => ({ membershipId: r.id, name: r.user.name, email: r.user.email }));
  },
);

import "server-only";
import { withUserTx } from "@/server/db";
import { db } from "@/server/db";
import type { RequestContext } from "@/server/auth/session";

/** Organizations the signed-in user belongs to (for the switcher). */
export async function listMyOrganizations(userId: string) {
  const rows = await withUserTx(userId, (tx) =>
    tx.membership.findMany({
      where: { userId, isActive: true, organization: { status: "ACTIVE" } },
      select: { organization: { select: { id: true, name: true, nameGu: true } } },
      orderBy: { createdAt: "asc" },
    }),
  );
  return rows.map((r) => r.organization);
}

export async function listMySessions(ctx: RequestContext) {
  return db.session.findMany({
    where: { userId: ctx.auth.userId, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { lastSeenAt: "desc" },
    take: 20,
    select: { id: true, createdAt: true, lastSeenAt: true, userAgent: true, ip: true },
  });
}

export async function getMySecurity(ctx: RequestContext) {
  const user = await db.user.findUniqueOrThrow({
    where: { id: ctx.auth.userId },
    select: { totpEnabledAt: true, recoveryCodeHashes: true, passwordChangedAt: true, lastLoginAt: true },
  });
  return {
    totpEnabled: user.totpEnabledAt != null,
    recoveryCodesLeft: user.recoveryCodeHashes.length,
    passwordChangedAt: user.passwordChangedAt,
    lastLoginAt: user.lastLoginAt,
  };
}

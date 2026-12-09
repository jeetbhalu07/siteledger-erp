import "server-only";
import { cache } from "react";
import { connection } from "next/server";
import { auth } from "./auth";
import { db, withTenantTx } from "../db";
import { env } from "../env";
import { isPermission, type Permission } from "../authz/permissions";
import type { AuthContext } from "../authz/authorize";

const TOUCH_INTERVAL_MS = 60_000;

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  locale: string;
  mustChangePassword: boolean;
  totpEnabled: boolean;
};

export type CurrentSession = {
  sessionId: string;
  user: SessionUser;
  activeOrgId: string | null;
  stepUpAt: Date | null;
};

/** Validates the session cookie against the database. Returns null when not signed in. */
export const getCurrentSession = cache(async (): Promise<CurrentSession | null> => {
  // Per-request: never part of a prerendered shell or a runtime prefetch.
  await connection();
  const s = await auth();
  if (!s?.sid) return null;
  const row = await db.session.findUnique({ where: { id: s.sid }, include: { user: true } });
  if (!row || row.revokedAt || !row.user.isActive) return null;
  const now = Date.now();
  const idleMs = env().SESSION_IDLE_MINUTES * 60_000;
  if (row.expiresAt.getTime() <= now || row.lastSeenAt.getTime() + idleMs <= now) {
    await db.session.updateMany({ where: { id: row.id, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: "expired" } });
    return null;
  }
  if (now - row.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
    await db.session.update({ where: { id: row.id }, data: { lastSeenAt: new Date() } });
  }
  return {
    sessionId: row.id,
    activeOrgId: row.activeOrgId,
    stepUpAt: row.stepUpAt,
    user: {
      id: row.user.id,
      name: row.user.name,
      email: row.user.email,
      locale: row.user.locale,
      mustChangePassword: row.user.mustChangePassword,
      totpEnabled: row.user.totpEnabledAt != null,
    },
  };
});

export type RequestContext = {
  session: CurrentSession;
  auth: AuthContext;
  org: { id: string; name: string; nameGu: string | null; slug: string; logoAttachmentId: string | null };
  roles: { key: string; name: string; nameGu: string | null }[];
  /** At least one of the user's roles requires two-step verification. */
  mfaRequired: boolean;
  mfaSetupRequired: boolean;
  uiMode: "simple" | "advanced";
};

/** Full authorization context for the active organization, or null if not usable. */
export const getRequestContext = cache(async (): Promise<RequestContext | null> => {
  const session = await getCurrentSession();
  if (!session?.activeOrgId) return null;
  const orgId = session.activeOrgId;
  const userId = session.user.id;

  const data = await withTenantTx({ orgId, userId }, async (tx) => {
    const membership = await tx.membership.findUnique({
      where: { organizationId_userId: { organizationId: orgId, userId } },
      include: {
        organization: true,
        roles: { include: { role: { include: { permissions: true } } } },
        sites: { select: { siteId: true } },
      },
    });
    const pref = await tx.userPreference.findUnique({ where: { userId_key: { userId, key: "uiMode" } } });
    return { membership, uiMode: pref?.value };
  });
  const m = data.membership;
  if (!m || !m.isActive || m.organization.status !== "ACTIVE") return null;

  const permissions = new Set<Permission>();
  let requiresMfa = false;
  for (const { role } of m.roles) {
    if (role.requiresMfa) requiresMfa = true;
    for (const p of role.permissions) if (isPermission(p.permission)) permissions.add(p.permission);
  }
  const uiMode = data.uiMode === "advanced" && permissions.has("ui.advanced") ? "advanced" : "simple";

  return {
    session,
    auth: {
      userId,
      sessionId: session.sessionId,
      orgId,
      membershipId: m.id,
      permissions,
      allSites: m.allSites,
      siteIds: m.sites.map((s) => s.siteId),
      stepUpAt: session.stepUpAt,
    },
    org: {
      id: m.organization.id,
      name: m.organization.name,
      nameGu: m.organization.nameGu,
      slug: m.organization.slug,
      logoAttachmentId: m.organization.logoAttachmentId,
    },
    roles: m.roles.map(({ role }) => ({ key: role.key, name: role.name, nameGu: role.nameGu })),
    mfaRequired: requiresMfa,
    mfaSetupRequired: requiresMfa && !session.user.totpEnabled,
    uiMode,
  };
});

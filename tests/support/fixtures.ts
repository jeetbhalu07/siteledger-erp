import { randomBytes, randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { provisionOrganization } from "@/server/org/provision";
import { hashPassword } from "@/server/security/password";
import { encryptString, sha256Hex } from "@/server/security/crypto";
import { generateTotpSecret } from "@/server/security/totp";
import { normalizeRecoveryCode, totpSecretContext } from "@/server/auth/login-service";
import { isPermission, type Permission } from "@/server/authz/permissions";
import type { RequestContext } from "@/server/auth/session";

/** Owner-role client for arranging test data (bypasses RLS, like the seed). Never used by app code. */
export const ownerDb = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.MIGRATION_DATABASE_URL! }) });

export const info = { ip: "203.0.113.10", userAgent: "vitest", requestId: "test" };

export function uniq(prefix: string) {
  return `${prefix}-${randomBytes(4).toString("hex")}`;
}

export async function createUser(opts: { name?: string; mustChangePassword?: boolean; totp?: boolean; recoveryCodes?: string[] } = {}) {
  const password = `pw-${randomBytes(9).toString("base64url")}`;
  const id = randomUUID();
  const totpSecret = opts.totp ? generateTotpSecret() : null;
  const user = await ownerDb.user.create({
    data: {
      id,
      email: `${uniq("user")}@example.test`,
      name: opts.name ?? "Test User",
      passwordHash: await hashPassword(password),
      mustChangePassword: opts.mustChangePassword ?? false,
      totpSecretEnc: totpSecret ? encryptString(totpSecret, totpSecretContext(id)) : null,
      totpEnabledAt: totpSecret ? new Date() : null,
      recoveryCodeHashes: (opts.recoveryCodes ?? []).map((c) => sha256Hex(normalizeRecoveryCode(c))),
    },
  });
  return { user, password, totpSecret };
}

/** Creates an organization whose Super Admin is a fresh user. */
export async function createOrg(name = "Org") {
  const admin = await createUser({ name: `${name} Admin` });
  const { org } = await ownerDb.$transaction((tx) => provisionOrganization(tx, { name, slug: uniq("org"), admin: { userId: admin.user.id } }));
  return { org, admin };
}

export async function addMember(orgId: string, roleKeys: string[], opts: { allSites?: boolean; userId?: string; totp?: boolean; active?: boolean } = {}) {
  const u = opts.userId ? null : await createUser({ totp: opts.totp });
  const userId = opts.userId ?? u!.user.id;
  const roles = await ownerDb.role.findMany({ where: { organizationId: orgId, key: { in: roleKeys } } });
  const membership = await ownerDb.membership.create({
    data: { organizationId: orgId, userId, allSites: opts.allSites ?? false, isActive: opts.active ?? true },
  });
  await ownerDb.membershipRole.createMany({ data: roles.map((r) => ({ organizationId: orgId, membershipId: membership.id, roleId: r.id })) });
  return { membership, user: u?.user ?? (await ownerDb.user.findUniqueOrThrow({ where: { id: userId } })), password: u?.password, totpSecret: u?.totpSecret };
}

/** Builds the same RequestContext the app derives from a signed-in session, with a real session row. */
export async function contextFor(orgId: string, userId: string, opts: { stepUp?: boolean; uiMode?: "simple" | "advanced" } = {}): Promise<RequestContext> {
  const m = await ownerDb.membership.findUniqueOrThrow({
    where: { organizationId_userId: { organizationId: orgId, userId } },
    include: { organization: true, user: true, roles: { include: { role: { include: { permissions: true } } } }, sites: true },
  });
  const session = await ownerDb.session.create({
    data: { userId, activeOrgId: orgId, expiresAt: new Date(Date.now() + 3_600_000), stepUpAt: opts.stepUp ? new Date() : null, mfaVerified: true },
  });
  const permissions = new Set<Permission>();
  let requiresMfa = false;
  for (const { role } of m.roles) {
    if (role.requiresMfa) requiresMfa = true;
    for (const p of role.permissions) if (isPermission(p.permission)) permissions.add(p.permission);
  }
  const totpEnabled = m.user.totpEnabledAt != null;
  return {
    session: {
      sessionId: session.id,
      activeOrgId: orgId,
      stepUpAt: session.stepUpAt,
      user: { id: userId, name: m.user.name, email: m.user.email, locale: "en", mustChangePassword: m.user.mustChangePassword, totpEnabled },
    },
    auth: {
      userId, sessionId: session.id, orgId, membershipId: m.id, permissions,
      allSites: m.allSites, siteIds: m.sites.map((s) => s.siteId), stepUpAt: session.stepUpAt,
    },
    org: { id: orgId, name: m.organization.name, nameGu: m.organization.nameGu, slug: m.organization.slug, logoAttachmentId: m.organization.logoAttachmentId },
    roles: m.roles.map(({ role }) => ({ key: role.key, name: role.name, nameGu: role.nameGu })),
    mfaRequired: requiresMfa,
    mfaSetupRequired: requiresMfa && !totpEnabled,
    uiMode: opts.uiMode ?? "simple",
  };
}

/** A 1x1 PNG. */
/** A valid 1×1 PNG (correct chunk lengths and CRCs; uploads now parse PNG chunks to remove metadata). */
export const PNG_1PX = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000b49444154789c6360000200000500017a5eab3f0000000049454e44ae426082",
  "hex",
);

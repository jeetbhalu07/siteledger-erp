import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { SYSTEM_ROLES } from "../authz/system-roles";

type Client = Prisma.TransactionClient;

export type ProvisionInput = {
  name: string;
  slug: string;
  defaultLocale?: "en" | "gu";
  admin: { userId: string };
};

/**
 * Creates an organization with the built-in roles and makes `admin` its Super Admin.
 * Must run in a transaction whose tenant context will be set to the new organization
 * (platform-level operation: seed or, later, platform sign-up — never a tenant user action).
 */
export async function provisionOrganization(tx: Client, input: ProvisionInput) {
  const org = await tx.organization.create({
    data: { name: input.name, slug: input.slug, defaultLocale: input.defaultLocale ?? "en" },
  });
  await tx.$executeRaw`SELECT set_config('app.org_id', ${org.id}, true), set_config('app.user_id', ${input.admin.userId}, true)`;

  const roleIds = new Map<string, string>();
  for (const tpl of SYSTEM_ROLES) {
    const role = await tx.role.create({
      data: {
        organizationId: org.id, key: tpl.key, name: tpl.name, nameGu: tpl.nameGu,
        isSystem: true, requiresMfa: tpl.requiresMfa,
        permissions: { create: tpl.permissions.map((permission) => ({ organizationId: org.id, permission })) },
      },
    });
    roleIds.set(tpl.key, role.id);
  }

  const membership = await tx.membership.create({
    data: {
      organizationId: org.id, userId: input.admin.userId, allSites: true,
      roles: { create: [{ organizationId: org.id, roleId: roleIds.get("super_admin")! }] },
    },
  });
  await tx.$queryRaw`SELECT audit_append(${org.id}::uuid, NULL::uuid, 'org.provision', 'organization', ${org.id},
    NULL::jsonb, ${JSON.stringify({ name: org.name, slug: org.slug, adminUserId: input.admin.userId, roles: [...roleIds.keys()] })}::jsonb,
    NULL, NULL, NULL)`;
  return { org, membership, roleIds };
}

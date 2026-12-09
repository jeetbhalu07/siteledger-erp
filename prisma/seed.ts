/**
 * Creates the first organization and its Super Admin from environment variables.
 * Idempotent: does nothing if the organization slug already exists.
 * Runs as the schema owner (MIGRATION_DATABASE_URL). Contains no business or financial data.
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { hashPassword } from "../src/server/security/password";
import { passwordSchema, emailSchema } from "../src/lib/validation";
import { provisionOrganization } from "../src/server/org/provision";

function required(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`${name} is required for seeding (see .env.example)`);
  return v;
}

async function main() {
  const url = required("MIGRATION_DATABASE_URL");
  const orgName = required("SEED_ORG_NAME");
  const orgSlug = required("SEED_ORG_SLUG").toLowerCase();
  const adminName = required("SEED_ADMIN_NAME");
  const adminEmail = emailSchema.parse(required("SEED_ADMIN_EMAIL"));
  const adminPassword = passwordSchema.parse(required("SEED_ADMIN_PASSWORD"));
  if (!/^[a-z0-9-]{3,40}$/u.test(orgSlug)) throw new Error("SEED_ORG_SLUG must be 3-40 chars: a-z, 0-9, -");

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  try {
    if (await prisma.organization.findUnique({ where: { slug: orgSlug } })) {
      console.log(`Organization "${orgSlug}" already exists — nothing to do.`);
      return;
    }
    const passwordHash = await hashPassword(adminPassword);
    await prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({ where: { email: adminEmail } });
      const user =
        existing ??
        (await tx.user.create({ data: { email: adminEmail, name: adminName, passwordHash, mustChangePassword: true } }));
      await provisionOrganization(tx, { name: orgName, slug: orgSlug, admin: { userId: user.id } });
    });
    console.log(`Created organization "${orgName}" with Super Admin ${adminEmail}.`);
    console.log("The admin must change the password and set up two-step verification at first sign-in.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

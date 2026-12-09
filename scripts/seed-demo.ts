/**
 * Creates ONE clearly labelled SYNTHETIC demo organization for manual review of Phase 1:
 *   npm run demo:seed
 *
 * - Targets the development database from .env (`siteledger` or `siteledger_<suffix>` only; refuses production).
 * - Creates a new organization with slug `demo-review` and never touches any other organization.
 *   If `demo-review` already exists it does nothing (idempotent; it never deletes or resets data).
 * - Everything it records is fictional. The business type, GST status, partner shares and the "CA approval"
 *   are SIMULATED demo values. They are not decisions for any real business, and no real CA has reviewed anything.
 * - Demo users must change the one-time password and set up two-step verification at first sign-in
 *   (the normal login flow; there is no test-only bypass).
 * - One-time passwords go to .secrets/demo.json (git-ignored, mode 600). They are never printed.
 */
import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { assertSiteLedgerDatabaseUrl, databaseNameOf } from "@/config/database-guard";

const SLUG = "demo-review";
const ORG_NAME = "DEMO – Sample Builders (synthetic)";
const ORG_NAME_GU = "ડેમો – નમૂના બિલ્ડર્સ (કાલ્પનિક)";
const SIMULATED = "SIMULATED – demo only, not a real CA approval";

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("Refusing to seed demo data with NODE_ENV=production");
  const ownerUrl = process.env.MIGRATION_DATABASE_URL;
  const appUrl = process.env.DATABASE_URL;
  if (!ownerUrl || !appUrl) throw new Error("MIGRATION_DATABASE_URL and DATABASE_URL are required (.env)");
  assertSiteLedgerDatabaseUrl(ownerUrl, "MIGRATION_DATABASE_URL");
  assertSiteLedgerDatabaseUrl(appUrl, "DATABASE_URL");
  if (databaseNameOf(ownerUrl) !== databaseNameOf(appUrl)) throw new Error("DATABASE_URL and MIGRATION_DATABASE_URL point to different databases");

  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: ownerUrl }) });
  try {
    if (await db.organization.findUnique({ where: { slug: SLUG } })) {
      console.log(`Demo organization "${SLUG}" already exists in ${databaseNameOf(ownerUrl)} — nothing to do.`);
      return;
    }
    const { hashPassword } = await import("@/server/security/password");
    const { provisionOrganization } = await import("@/server/org/provision");
    const { withTenantTx } = await import("@/server/db");
    const setup = await import("@/modules/setup/service");
    const { createFiscalYear } = await import("@/modules/ledger/service");
    const { provisionChart, resolveRole } = await import("@/modules/coa/service");
    const { createMoneyAccount } = await import("@/modules/cashbank/service");
    const vouchers = await import("@/modules/vouchers/service");
    const imports = await import("@/modules/imports/service");

    // Users: one-time passwords; first sign-in forces a new password (and 2FA for owner/accountant roles).
    const people = [
      { key: "owner", name: "Demo Owner (synthetic)", email: "demo.owner@example.test", roles: ["owner"], uiMode: "advanced" },
      { key: "accountant", name: "Demo Accountant (synthetic)", email: "demo.accountant@example.test", roles: ["accountant"], uiMode: "advanced" },
      { key: "clerk", name: "Demo Clerk (synthetic)", email: "demo.clerk@example.test", roles: ["data_entry"], uiMode: "simple" },
    ] as const;
    const taken = await db.user.findMany({ where: { email: { in: people.map((p) => p.email) } }, select: { email: true } });
    if (taken.length) throw new Error(`Demo user e-mail already in use: ${taken.map((t) => t.email).join(", ")} — nothing created`);

    const creds: Record<string, { email: string; oneTimePassword: string; role: string }> = {};
    const ids: Record<string, string> = {};
    for (const p of people) {
      const pw = `Demo-${randomBytes(12).toString("base64url")}`;
      const u = await db.user.create({ data: { email: p.email, name: p.name, passwordHash: await hashPassword(pw), mustChangePassword: true } });
      ids[p.key] = u.id;
      creds[p.key] = { email: p.email, oneTimePassword: pw, role: p.roles.join(",") };
      await db.userPreference.create({ data: { userId: u.id, key: "uiMode", value: p.uiMode } });
    }
    const { org } = await db.$transaction((tx) => provisionOrganization(tx, { name: ORG_NAME, slug: SLUG, admin: { userId: ids.owner! } }));
    await db.organization.update({ where: { id: org.id }, data: { nameGu: ORG_NAME_GU } });
    for (const p of people.slice(1)) {
      const roles = await db.role.findMany({ where: { organizationId: org.id, key: { in: [...p.roles] } } });
      const m = await db.membership.create({ data: { organizationId: org.id, userId: ids[p.key]!, allSites: true, isActive: true } });
      await db.membershipRole.createMany({ data: roles.map((r) => ({ organizationId: org.id, membershipId: m.id, roleId: r.id })) });
    }
    // The provisioned admin membership is Super Admin; also give the demo owner the Owner role.
    const ownerRole = await db.role.findFirstOrThrow({ where: { organizationId: org.id, key: "owner" } });
    const ownerMembership = await db.membership.findFirstOrThrow({ where: { organizationId: org.id, userId: ids.owner! } });
    await db.membershipRole.create({ data: { organizationId: org.id, membershipId: ownerMembership.id, roleId: ownerRole.id } });

    const actor = { orgId: org.id, userId: ids.owner! };
    const tx = <T>(fn: (t: Parameters<Parameters<typeof withTenantTx>[1]>[0]) => Promise<T>) => withTenantTx(actor, fn);

    // Business setup: SIMULATED values only.
    await tx((t) => setup.saveProfile(t, actor, { legalName: ORG_NAME }));
    await tx((t) => setup.setLegalStructure(t, actor, "PARTNERSHIP"));
    const partners = [
      { name: "Demo Partner A (synthetic)", nameGu: "ડેમો ભાગીદાર A", profitSharePct: "40", agreedCapital: "500000" },
      { name: "Demo Partner B (synthetic)", nameGu: "ડેમો ભાગીદાર B", profitSharePct: "35", agreedCapital: "400000" },
      { name: "Demo Partner C (synthetic)", nameGu: "ડેમો ભાગીદાર C", profitSharePct: "25", agreedCapital: "300000" },
    ];
    const partnerIds: string[] = [];
    for (const p of partners) {
      const o = await tx((t) => setup.saveOwner(t, actor, { ...p, role: "PARTNER" as never, notes: "Synthetic demo person" }));
      await tx((t) => setup.confirmOwner(t, actor, o.id));
      partnerIds.push(o.id);
    }
    await tx((t) => setup.setPolicy(t, actor, "tax.gst.registration", { status: "NONE" }, "2026-04-01", "Demo value"));
    await tx((t) => setup.setPolicy(t, actor, "fy.startMonth", 4, "2026-04-01"));
    await tx((t) => createFiscalYear(t, actor, { startYear: 2026, startMonth: 4 }));
    await tx((t) => provisionChart(t, actor, { includeOptional: [] }));
    const bank = await tx((t) => createMoneyAccount(t, actor, { kind: "BANK", name: "Demo Bank (synthetic)", nameGu: "ડેમો બેંક", bankName: "Demo Bank Ltd", branch: "Demo Branch", bankKind: "CURRENT", accountLast4: "0000", ifsc: "DEMO0000001" }));
    await tx((t) => setup.setPolicy(t, actor, "coa.templateApproval", { templateKey: "PARTNERSHIP", templateVersion: "v1", approvedByName: SIMULATED, approvedOn: "2026-04-01" }, "2026-04-01", SIMULATED));
    await tx((t) => setup.activateAccounting(t, actor));
    // A fourth person kept as a DRAFT, to show undecided stakeholders (added after activation; has no accounts).
    await tx((t) => setup.saveOwner(t, actor, { name: "Possible fourth partner (demo draft)", role: "PARTNER" as never, notes: "Draft only — not confirmed" }));

    const role = (r: string) => tx((t) => resolveRole(t, org.id, r));
    const cash = await role("CASH_DEFAULT");
    const acc = { revenue: await role("CONTRACT_REVENUE"), material: await role("MATERIAL_CONSUMED"), misc: await role("SITE_MISC"), labour: await role("LABOUR_DIRECT"), machinery: await role("MACHINERY") };

    const post = async (intent: string, payload: Record<string, unknown>) => {
      const v = await tx((t) => vouchers.createDraft(t, actor, { intent, payload }));
      await tx((t) => vouchers.postVoucher(t, actor, v.id));
      return v.id;
    };
    const demo = (s: string) => `DEMO: ${s}`;
    // Receipts (partners' capital, client payment), payments, a contra transfer and a journal. All amounts are fictional.
    for (const [i, id] of partnerIds.entries()) {
      await post("OWNER_CAPITAL_IN", { voucherDate: "2026-04-06", amount: partners[i]!.agreedCapital, ownerId: id, moneyAccountId: bank.id, narration: demo("partner capital") });
    }
    await post("MONEY_IN", { voucherDate: "2026-05-10", amount: "250000.00", moneyAccountId: bank.id, otherAccountId: acc.revenue, counterparty: "Demo Client (synthetic)", referenceNo: "DEMO-RA-1", narration: demo("client running bill payment") });
    await post("TRANSFER", { voucherDate: "2026-05-12", amount: "50000.00", fromAccountId: bank.id, toAccountId: cash, narration: demo("cash withdrawn for site") });
    await post("MONEY_OUT", { voucherDate: "2026-05-15", amount: "45250.75", moneyAccountId: bank.id, otherAccountId: acc.material, counterparty: "Demo Cement Traders (synthetic)", referenceNo: "DEMO-INV-17", narration: demo("cement") });
    await post("MONEY_OUT", { voucherDate: "2026-05-20", amount: "32000.00", moneyAccountId: cash, otherAccountId: acc.labour, narration: demo("weekly labour") });
    await post("MONEY_OUT", { voucherDate: "2026-06-02", amount: "1850.50", moneyAccountId: cash, otherAccountId: acc.misc, narration: demo("site tea, water, small tools") });
    await post("MANUAL_JOURNAL", { voucherDate: "2026-06-30", amount: "1500.00", narration: demo("reclassify generator diesel from site misc to machinery"), lines: [
      { accountId: acc.machinery, debit: "1500.00", credit: "0" }, { accountId: acc.misc, debit: "0", credit: "1500.00" },
    ] });
    const wrong = await post("MONEY_OUT", { voucherDate: "2026-06-05", amount: "700.00", moneyAccountId: cash, otherAccountId: acc.misc, narration: demo("entered twice by mistake") });
    await tx((t) => vouchers.reverseVoucher(t, actor, { id: wrong, reason: "Demo: duplicate entry undone", reversalDate: "2026-06-05" }));
    // A draft that must NOT appear in any balance or report.
    await tx((t) => vouchers.createDraft(t, actor, { intent: "MONEY_OUT", payload: { voucherDate: "2026-07-01", amount: "9999.00", moneyAccountId: cash, otherAccountId: acc.misc, narration: demo("draft — not recorded, excluded from reports") } }));

    // Historical import PREVIEW: staged and checked only. Recording stays blocked (no approved migration plan, gate G6).
    const src = await tx((t) => imports.registerSource(t, actor, { kind: "CSV", name: "Demo old office sheet (synthetic)", description: "Fictional rows for the import preview", coversFrom: null, coversTo: null, custodian: null }));
    const csv = "account_code,debit,credit,narration\n1101,15000.00,,Demo cash in hand\n4201,,15000.00,Demo balancing row\n9999,10.00,,Demo row with an unknown code\n";
    await tx((t) => imports.stageImport(t, actor, { sourceId: src.id, kind: "OPENING_BALANCES" as never, fileName: "demo-opening.csv", bytes: new TextEncoder().encode(csv), asOfDate: "2026-04-01" }));

    mkdirSync(".secrets", { recursive: true, mode: 0o700 });
    writeFileSync(".secrets/demo.json", JSON.stringify({ organization: ORG_NAME, database: databaseNameOf(ownerUrl), url: "http://localhost:3000", note: "Synthetic demo. One-time passwords: you must set a new password (and 2FA for owner/accountant) at first sign-in.", users: creds }, null, 2), { mode: 0o600 });
    console.log(`Created synthetic demo organization "${ORG_NAME}" in ${databaseNameOf(ownerUrl)}.`);
    console.log("Sign-in details: .secrets/demo.json (git-ignored, mode 600). Passwords are not printed.");
  } finally {
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

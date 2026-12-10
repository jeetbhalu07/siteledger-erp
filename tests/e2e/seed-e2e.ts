/**
 * Creates the E2E fixtures in the TEST database and writes their generated credentials to
 * .secrets/e2e.json (git-ignored, mode 600). Run by Playwright's global setup.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { loadTestEnv } from "../support/load-test-env";

loadTestEnv();

async function main() {
  const { addMember, createOrg, createUser, ownerDb } = await import("../support/fixtures");
  const { org: orgA, admin } = await createOrg("Shree Ganesh Constructions");
  await ownerDb.organization.update({ where: { id: orgA.id }, data: { nameGu: "શ્રી ગણેશ કન્સ્ટ્રક્શન્સ" } });
  // Admin with 2FA already enrolled.
  const adminUser = await createUser({ name: "Asha Patel", totp: true });
  await addMember(orgA.id, ["super_admin"], { userId: adminUser.user.id, allSites: true });
  // First-time user: must change password and enrol 2FA (owner role requires it).
  const newcomer = await createUser({ name: "Nikhil Shah", mustChangePassword: true });
  await addMember(orgA.id, ["owner"], { userId: newcomer.user.id, allSites: true });
  // Read-only user without 2FA.
  const viewer = await addMember(orgA.id, ["read_only"]);
  await ownerDb.user.update({ where: { id: viewer.user.id }, data: { name: "Vipul Joshi" } });
  // A second organization, to prove isolation through the UI.
  const { org: orgB } = await createOrg("Other Builders");
  const outsider = await addMember(orgB.id, ["data_entry"]);
  void admin;
  // A third organization whose stored text is hostile markup, for the XSS regression test (xss.spec.ts).
  const { XSS } = await import("./xss-payloads");
  const { org: orgX } = await createOrg(XSS.orgName);
  const xssAdmin = await createUser({ name: XSS.adminName, totp: true });
  await addMember(orgX.id, ["super_admin"], { userId: xssAdmin.user.id, allSites: true });
  const xssMember = await addMember(orgX.id, ["read_only"]);
  await ownerDb.user.update({ where: { id: xssMember.user.id }, data: { name: XSS.memberName } });

  // A fourth, fully set-up SYNTHETIC organization for the accounting journeys (phase1-accounting.spec.ts).
  // Its business type, "CA approval" and policies are test fixtures only, not decisions for any real business.
  const demo = await seedDemoAccounting(createOrg, createUser, addMember, ownerDb);

  const out = {
    admin: { email: adminUser.user.email, password: adminUser.password, totpSecret: adminUser.totpSecret },
    newcomer: { email: newcomer.user.email, password: newcomer.password },
    viewer: { email: viewer.user.email, password: viewer.password },
    otherOrgMembershipId: outsider.membership.id,
    demo,
    xss: { email: xssAdmin.user.email, password: xssAdmin.password, totpSecret: xssAdmin.totpSecret, memberMembershipId: xssMember.membership.id },
  };
  mkdirSync(".secrets", { recursive: true, mode: 0o700 });
  writeFileSync(".secrets/e2e.json", JSON.stringify(out, null, 2), { mode: 0o600 });
  await ownerDb.$disconnect();
}

type Fx = typeof import("../support/fixtures");
async function seedDemoAccounting(createOrg: Fx["createOrg"], createUser: Fx["createUser"], addMember: Fx["addMember"], ownerDb: Fx["ownerDb"]) {
  const { withTenantTx } = await import("@/server/db");
  const setup = await import("@/modules/setup/service");
  const { createFiscalYear } = await import("@/modules/ledger/service");
  const { provisionChart } = await import("@/modules/coa/service");
  const { createMoneyAccount } = await import("@/modules/cashbank/service");
  const { registerSource } = await import("@/modules/imports/service");
  const { org, admin } = await createOrg("Demo Builders (test)");
  const actor = { orgId: org.id, userId: admin.user.id };
  const tx = <T>(fn: (t: Parameters<Parameters<typeof withTenantTx>[1]>[0]) => Promise<T>) => withTenantTx(actor, fn);
  await tx((t) => setup.saveProfile(t, actor, { legalName: "Demo Builders (test)" }));
  await tx((t) => setup.setLegalStructure(t, actor, "PROPRIETORSHIP"));
  const o = await tx((t) => setup.saveOwner(t, actor, { name: "Demo Proprietor", role: "PROPRIETOR" as never, profitSharePct: "" }));
  await tx((t) => setup.confirmOwner(t, actor, o.id));
  await tx((t) => setup.setPolicy(t, actor, "tax.gst.registration", { status: "NONE" }, "2026-04-01"));
  await tx((t) => setup.setPolicy(t, actor, "fy.startMonth", 4, "2026-04-01"));
  await tx((t) => createFiscalYear(t, actor, { startYear: 2026, startMonth: 4 }));
  await tx((t) => provisionChart(t, actor, { includeOptional: [] }));
  await tx((t) => createMoneyAccount(t, actor, { kind: "BANK", name: "Demo Bank", nameGu: "ડેમો બેંક", bankName: "Demo Bank Ltd", branch: "Demo Branch", bankKind: "CURRENT", accountLast4: "4321", ifsc: "DEMO0123456" }));
  await tx((t) => setup.setPolicy(t, actor, "coa.templateApproval", { templateKey: "PROPRIETORSHIP", templateVersion: "v1", approvedByName: "Test CA (fixture)", approvedOn: "2026-04-01" }, "2026-04-01"));
  await tx((t) => setup.activateAccounting(t, actor));
  await tx((t) => registerSource(t, actor, { kind: "CSV", name: "Old office sheet", description: null, coversFrom: null, coversTo: null, custodian: null }));
  const accountant = await createUser({ name: "Kiran Shah", totp: true });
  await addMember(org.id, ["accountant"], { userId: accountant.user.id, allSites: true });
  await ownerDb.userPreference.create({ data: { userId: accountant.user.id, key: "uiMode", value: "advanced" } });
  const clerk = await addMember(org.id, ["data_entry"]);
  await ownerDb.user.update({ where: { id: clerk.user.id }, data: { name: "Ravi Mehta" } });
  // Phase 2 (sites and parties): an owner who manages sites, and two site supervisors (one per site).
  const siteOwner = await createUser({ name: "Nita Desai", totp: true });
  await addMember(org.id, ["owner"], { userId: siteOwner.user.id, allSites: true });
  const supervisor = await addMember(org.id, ["site_supervisor"]);
  await ownerDb.user.update({ where: { id: supervisor.user.id }, data: { name: "Mahesh Patel" } });
  const otherSupervisor = await addMember(org.id, ["site_supervisor"]);
  await ownerDb.user.update({ where: { id: otherSupervisor.user.id }, data: { name: "Suresh Joshi" } });
  return {
    accountant: { email: accountant.user.email, password: accountant.password, totpSecret: accountant.totpSecret },
    clerk: { email: clerk.user.email, password: clerk.password },
    owner: { email: siteOwner.user.email, password: siteOwner.password, totpSecret: siteOwner.totpSecret },
    supervisor: { email: supervisor.user.email, password: supervisor.password },
    otherSupervisor: { email: otherSupervisor.user.email, password: otherSupervisor.password },
  };
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

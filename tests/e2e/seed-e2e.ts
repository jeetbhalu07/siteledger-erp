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

  const out = {
    admin: { email: adminUser.user.email, password: adminUser.password, totpSecret: adminUser.totpSecret },
    newcomer: { email: newcomer.user.email, password: newcomer.password },
    viewer: { email: viewer.user.email, password: viewer.password },
    otherOrgMembershipId: outsider.membership.id,
  };
  mkdirSync(".secrets", { recursive: true, mode: 0o700 });
  writeFileSync(".secrets/e2e.json", JSON.stringify(out, null, 2), { mode: 0o600 });
  await ownerDb.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

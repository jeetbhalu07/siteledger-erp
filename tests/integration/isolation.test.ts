import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, withTenantTx } from "@/server/db";
import { recordAudit } from "@/server/audit/service";
import { uploadFile, readFile } from "@/server/files/service";
import { getMember, listMembers } from "@/features/users/queries";
import { listAudit } from "@/features/audit/queries";
import { addMember, contextFor, createOrg, info, ownerDb, PNG_1PX } from "../support/fixtures";

let A: Awaited<ReturnType<typeof createOrg>>;
let B: Awaited<ReturnType<typeof createOrg>>;
let bMember: Awaited<ReturnType<typeof addMember>>;

beforeAll(async () => {
  A = await createOrg("Isolation A");
  B = await createOrg("Isolation B");
  bMember = await addMember(B.org.id, ["data_entry"]);
});
afterAll(async () => {
  await ownerDb.$disconnect();
});

const scopeA = () => ({ orgId: A.org.id, userId: A.admin.user.id });

describe("organization isolation (row-level security, app role)", () => {
  it("returns only the current organization's rows", async () => {
    await withTenantTx(scopeA(), async (tx) => {
      const orgs = await tx.organization.findMany();
      expect(orgs.map((o) => o.id)).toEqual([A.org.id]);
      const roles = await tx.role.findMany();
      expect(roles.length).toBeGreaterThan(0);
      expect(roles.every((r) => r.organizationId === A.org.id)).toBe(true);
      expect(await tx.role.count({ where: { organizationId: B.org.id } })).toBe(0);
      expect(await tx.membership.count({ where: { organizationId: B.org.id } })).toBe(0);
      expect(await tx.membershipRole.count({ where: { organizationId: B.org.id } })).toBe(0);
    });
  });

  it("returns nothing without a tenant context", async () => {
    expect(await db.role.count()).toBe(0);
    expect(await db.membership.count()).toBe(0);
    expect(await db.organization.count()).toBe(0);
    expect(await db.auditLog.count()).toBe(0);
  });

  it("refuses writes into another organization", async () => {
    await expect(
      withTenantTx(scopeA(), (tx) => tx.role.create({ data: { organizationId: B.org.id, key: "intruder", name: "Intruder" } })),
    ).rejects.toThrow();
    const updated = await withTenantTx(scopeA(), (tx) => tx.role.updateMany({ where: { organizationId: B.org.id }, data: { name: "hacked" } }));
    expect(updated.count).toBe(0);
    const deleted = await withTenantTx(scopeA(), (tx) => tx.membership.deleteMany({ where: { id: bMember.membership.id } }));
    expect(deleted.count).toBe(0);
    expect(await ownerDb.role.count({ where: { name: "hacked" } })).toBe(0);
  });

  it("blocks cross-organization links even when ids are known", async () => {
    const bRole = await ownerDb.role.findFirstOrThrow({ where: { organizationId: B.org.id, key: "super_admin" } });
    const aMembership = await ownerDb.membership.findFirstOrThrow({ where: { organizationId: A.org.id } });
    await expect(
      withTenantTx(scopeA(), (tx) =>
        tx.membershipRole.create({ data: { organizationId: A.org.id, membershipId: aMembership.id, roleId: bRole.id } }),
      ),
    ).rejects.toThrow();
  });

  it("keeps audit records per organization", async () => {
    await withTenantTx(scopeA(), (tx) => recordAudit(tx, { orgId: A.org.id, actorUserId: A.admin.user.id, action: "test.isolation", entity: "test" }));
    const ctxB = await contextFor(B.org.id, B.admin.user.id, { uiMode: "advanced" });
    const bAudit = await listAudit(ctxB, {});
    expect(bAudit.rows.some((r) => r.action === "test.isolation")).toBe(false);
    const ctxA = await contextFor(A.org.id, A.admin.user.id, { uiMode: "advanced" });
    expect((await listAudit(ctxA, {})).rows.some((r) => r.action === "test.isolation")).toBe(true);
  });

  it("hides other organizations' people and files from services", async () => {
    const ctxA = await contextFor(A.org.id, A.admin.user.id);
    const ctxB = await contextFor(B.org.id, B.admin.user.id);
    const members = await listMembers(ctxA, {});
    expect(members.rows.some((r) => r.user.id === bMember.user.id)).toBe(false);
    expect(await getMember(ctxA, bMember.membership.id)).toBeNull();
    const file = await uploadFile(ctxB.auth, { purpose: "org-logo", fileName: "b.png", bytes: PNG_1PX }, info);
    await expect(readFile(ctxA.auth, file.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await readFile(ctxB.auth, file.id)).bytes.equals(PNG_1PX)).toBe(true);
  });
});

describe("database privileges of the application role", () => {
  it("cannot change schema", async () => {
    await expect(db.$executeRawUnsafe("CREATE TABLE hack (id int)")).rejects.toThrow();
    await expect(db.$executeRawUnsafe("ALTER TABLE role DISABLE ROW LEVEL SECURITY")).rejects.toThrow();
  });

  it("cannot modify or delete audit records, nor insert them directly", async () => {
    await expect(db.$executeRawUnsafe("UPDATE audit_log SET action = 'x'")).rejects.toThrow();
    await expect(db.$executeRawUnsafe("DELETE FROM audit_log")).rejects.toThrow();
    await expect(
      db.$executeRawUnsafe("INSERT INTO audit_log (chain_key, seq, action, entity, prev_hash, hash) VALUES ('x', 1, 'a', 'b', 'c', 'd')"),
    ).rejects.toThrow();
  });

  it("can only read the migration history", async () => {
    await expect(db.$executeRawUnsafe("DELETE FROM _prisma_migrations")).rejects.toThrow();
  });
});

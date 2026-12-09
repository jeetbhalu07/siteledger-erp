import { afterAll, describe, expect, it } from "vitest";
import { db, withTenantTx } from "@/server/db";
import { recordAudit, verifyAllAuditChains, verifyAuditChain } from "@/server/audit/service";
import { createOrg, ownerDb } from "../support/fixtures";

afterAll(async () => {
  await ownerDb.$disconnect();
});

describe("audit log", () => {
  it("chains records with increasing sequence numbers and verifies them", async () => {
    const { org, admin } = await createOrg("Audit A");
    const scope = { orgId: org.id, userId: admin.user.id };
    for (let i = 0; i < 3; i++) {
      await withTenantTx(scope, (tx) => recordAudit(tx, { orgId: org.id, actorUserId: admin.user.id, action: "test.event", entity: "test", after: { i } }));
    }
    const rows = await ownerDb.auditLog.findMany({ where: { chainKey: org.id }, orderBy: { seq: "asc" } });
    expect(rows.map((r) => Number(r.seq))).toEqual([1, 2, 3, 4]);
    for (let i = 1; i < rows.length; i++) expect(rows[i]!.prevHash).toBe(rows[i - 1]!.hash);
    expect(await verifyAuditChain(ownerDb, org.id)).toMatchObject({ checked: 4, brokenSeq: null });
  });

  it("lets a tenant verify only its own chain; the system job still verifies all (F-05)", async () => {
    const { org: a, admin } = await createOrg("Audit scope A");
    const { org: b } = await createOrg("Audit scope B");
    const scope = { orgId: a.id, userId: admin.user.id };
    await expect(withTenantTx(scope, (tx) => verifyAuditChain(tx, a.id))).resolves.toMatchObject({ brokenSeq: null });
    await expect(withTenantTx(scope, (tx) => verifyAuditChain(tx, b.id))).rejects.toThrow(/tenant context/u);
    await expect(withTenantTx(scope, (tx) => verifyAuditChain(tx, "platform"))).rejects.toThrow(/tenant context/u);
    // No tenant context (app role, as the nightly worker runs): every chain, including other orgs and platform.
    expect(await verifyAuditChain(db, b.id)).toMatchObject({ brokenSeq: null });
    const all = await verifyAllAuditChains();
    expect(all.map((r) => r.chainKey)).toEqual(expect.arrayContaining([a.id, b.id]));
  });

  it("removes secrets before storing", async () => {
    const { org, admin } = await createOrg("Audit B");
    await withTenantTx({ orgId: org.id, userId: admin.user.id }, (tx) =>
      recordAudit(tx, {
        orgId: org.id, actorUserId: admin.user.id, action: "test.secret", entity: "user",
        after: { name: "Visible", passwordHash: "argon2id$...", nested: { totpSecretEnc: "v1.x", ok: 1 } },
      }),
    );
    const row = await ownerDb.auditLog.findFirstOrThrow({ where: { chainKey: org.id, action: "test.secret" } });
    expect(row.after).toEqual({ name: "Visible", nested: { ok: 1 } });
  });

  it("detects tampering by the database owner", async () => {
    const { org, admin } = await createOrg("Audit C");
    await withTenantTx({ orgId: org.id, userId: admin.user.id }, (tx) =>
      recordAudit(tx, { orgId: org.id, actorUserId: admin.user.id, action: "test.amount", entity: "test", after: { value: "100.00" } }),
    );
    // Simulates an attacker with owner access who bypasses the immutability trigger.
    await ownerDb.$transaction([
      ownerDb.$executeRawUnsafe("ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_update_delete"),
      ownerDb.$executeRawUnsafe(`UPDATE audit_log SET after = '{"value":"999.00"}' WHERE chain_key = '${org.id}' AND seq = 2`),
      ownerDb.$executeRawUnsafe("ALTER TABLE audit_log ENABLE TRIGGER audit_log_no_update_delete"),
    ]);
    expect(await verifyAuditChain(ownerDb, org.id)).toMatchObject({ brokenSeq: 2 });
    // Restore so the shared test database's nightly verification stays meaningful.
    await ownerDb.$transaction([
      ownerDb.$executeRawUnsafe("ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_update_delete"),
      ownerDb.$executeRawUnsafe(`UPDATE audit_log SET after = '{"value":"100.00"}' WHERE chain_key = '${org.id}' AND seq = 2`),
      ownerDb.$executeRawUnsafe("ALTER TABLE audit_log ENABLE TRIGGER audit_log_no_update_delete"),
    ]);
    expect(await verifyAuditChain(ownerDb, org.id)).toMatchObject({ brokenSeq: null });
  });

  it("blocks updates and deletes even for the owner while the trigger is on", async () => {
    await expect(ownerDb.$executeRawUnsafe("DELETE FROM audit_log")).rejects.toThrow();
    await expect(ownerDb.$executeRawUnsafe("TRUNCATE audit_log")).rejects.toThrow();
  });
});

describe("audit timestamps", () => {
  it("are read back as the correct instant", async () => {
    const { org, admin } = await createOrg("Audit Time");
    const before = Date.now();
    await withTenantTx({ orgId: org.id, userId: admin.user.id }, (tx) =>
      recordAudit(tx, { orgId: org.id, actorUserId: admin.user.id, action: "test.time", entity: "test" }),
    );
    const { db } = await import("@/server/db");
    const row = await withTenantTx({ orgId: org.id, userId: admin.user.id }, (tx) =>
      tx.auditLog.findFirstOrThrow({ where: { action: "test.time" }, select: { at: true } }),
    );
    void db;
    expect(Math.abs(row.at.getTime() - before)).toBeLessThan(60_000);
  });
});

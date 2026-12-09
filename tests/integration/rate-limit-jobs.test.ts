import { afterAll, describe, expect, it } from "vitest";
import { hitRateLimit, purgeRateLimits } from "@/server/security/rate-limit";
import { runAuditVerify, runCleanup } from "@/server/jobs/handlers";
import { checkHealth, latestMigration } from "@/server/health";
import { createOrg, ownerDb, uniq } from "../support/fixtures";

afterAll(async () => {
  await ownerDb.$disconnect();
});

describe("rate limiting", () => {
  it("allows up to the limit within a window, then resets in the next window", async () => {
    const key = uniq("rl");
    const t0 = new Date("2026-12-08T10:00:05Z");
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await hitRateLimit(key, 3, 60, t0));
    expect(results.map((r) => r.allowed)).toEqual([true, true, true, false]);
    expect(results[3]!.retryAfterSeconds).toBeGreaterThan(0);
    expect((await hitRateLimit(key, 3, 60, new Date("2026-12-08T10:01:05Z"))).allowed).toBe(true);
    expect(await purgeRateLimits(new Date("2026-12-08T10:01:00Z"))).toBeGreaterThanOrEqual(1);
  });
});

describe("background jobs and health", () => {
  it("verifies all audit chains and records the run", async () => {
    await createOrg("Jobs A");
    const result = await runAuditVerify();
    expect(result.chains).toBeGreaterThan(0);
    const run = await ownerDb.opsRun.findFirstOrThrow({ where: { kind: "AUDIT_VERIFY" }, orderBy: { startedAt: "desc" } });
    expect(run.status).toBe(result.ok ? "SUCCESS" : "FAILED");
  });

  it("removes expired sign-in artefacts and records the run", async () => {
    const { admin } = await createOrg("Jobs B");
    const user = admin.user;
    const old = new Date(Date.now() - 40 * 86_400_000);
    await ownerDb.session.create({ data: { userId: user.id, expiresAt: old, createdAt: old, lastSeenAt: old } });
    const result = await runCleanup();
    expect(result.sessions).toBeGreaterThanOrEqual(1);
    expect(await ownerDb.opsRun.count({ where: { kind: "CLEANUP", status: "SUCCESS" } })).toBeGreaterThanOrEqual(1);
  });

  it("app database sessions run in UTC (required for correct timestamp reads)", async () => {
    const { db } = await import("@/server/db");
    const rows = await db.$queryRaw<{ tz: string }[]>`SELECT current_setting('TimeZone') AS tz`;
    expect(rows[0]?.tz).toBe("UTC");
  });

  it("reports component health and the database version", async () => {
    const h = await checkHealth();
    expect(h.database.ok).toBe(true);
    expect(h.storage.ok).toBe(true);
    expect(h.jobs.ok).toBe(true);
    expect(await latestMigration()).toMatch(/^\d{14}_/u);
  });
});

import "server-only";
import { db } from "../db";
import { verifyAllAuditChains } from "../audit/service";
import { purgeRateLimits } from "../security/rate-limit";
import { logger } from "../logger";

async function recordRun<T extends Record<string, unknown>>(kind: string, fn: () => Promise<T>): Promise<T> {
  const run = await db.opsRun.create({ data: { kind, status: "RUNNING" } });
  try {
    const details = await fn();
    const failed = details.ok === false;
    await db.opsRun.update({
      where: { id: run.id },
      data: { status: failed ? "FAILED" : "SUCCESS", finishedAt: new Date(), details: JSON.parse(JSON.stringify(details)) },
    });
    return details;
  } catch (e) {
    await db.opsRun.update({
      where: { id: run.id },
      data: { status: "FAILED", finishedAt: new Date(), details: { error: e instanceof Error ? e.message.slice(0, 300) : "error" } },
    });
    throw e;
  }
}

/** Re-computes every organization's audit hash chain. A break is logged as an error. */
export async function runAuditVerify() {
  return recordRun("AUDIT_VERIFY", async () => {
    const results = await verifyAllAuditChains();
    const broken = results.filter((r) => r.brokenSeq !== null);
    if (broken.length) logger.error({ broken }, "audit chain verification failed");
    return { ok: broken.length === 0, chains: results.length, records: results.reduce((a, r) => a + r.checked, 0), broken };
  });
}

/** Removes expired authentication artefacts. Never touches business or audit data. */
export async function runCleanup() {
  return recordRun("CLEANUP", async () => {
    const day = 86_400_000;
    const now = Date.now();
    const [sessions, challenges, rateLimits] = await Promise.all([
      db.session.deleteMany({
        where: { OR: [{ expiresAt: { lt: new Date(now - 30 * day) } }, { revokedAt: { lt: new Date(now - 30 * day) } }] },
      }),
      db.loginChallenge.deleteMany({ where: { expiresAt: { lt: new Date(now - day) } } }),
      purgeRateLimits(new Date(now - day)),
    ]);
    return { ok: true, sessions: sessions.count, challenges: challenges.count, rateLimits };
  });
}

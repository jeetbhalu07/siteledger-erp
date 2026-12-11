import "server-only";
import { randomUUID } from "node:crypto";
import { db, withTenantTx } from "../db";
import { istDateString } from "@/lib/dates";
import { generateDueDrafts } from "@/modules/recurring/service";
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

/**
 * Turns due recurring templates into draft entries (P2-M7). Each template runs in its own organization transaction;
 * one failing template does not stop the others, and the job fails at the end (so pg-boss retries) if any did.
 * Re-running is safe: every date is made at most once.
 */
export async function runRecurringDrafts(today = istDateString(new Date())) {
  return recordRun("RECURRING_DRAFTS", async () => {
    const due = await db.$queryRaw<{ organization_id: string; template_id: string; created_by_id: string }[]>`SELECT * FROM recurring_due(${today}::date)`;
    const requestId = randomUUID();
    let created = 0, failed = 0, skipped = 0;
    const errors: { templateId: string; error: string }[] = [];
    for (const d of due) {
      try {
        const r = await withTenantTx({ orgId: d.organization_id, userId: d.created_by_id }, (tx) => generateDueDrafts(tx, d.organization_id, d.template_id, today, { requestId }), { timeout: 60_000 });
        created += r.created; failed += r.failed; skipped += r.skipped;
      } catch (e) {
        errors.push({ templateId: d.template_id, error: e instanceof Error ? e.message.slice(0, 200) : "error" });
      }
    }
    if (errors.length) logger.error({ errors }, "recurring drafts: some templates failed");
    const details = { ok: errors.length === 0, today, templates: due.length, created, failed, skipped, errors };
    if (errors.length) throw Object.assign(new Error("recurring drafts: some templates failed"), { details });
    return details;
  });
}

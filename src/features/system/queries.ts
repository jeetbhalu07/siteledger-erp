import "server-only";
import { db } from "@/server/db";
import { authorize } from "@/server/authz/authorize";
import type { RequestContext } from "@/server/auth/session";
import { checkHealth, latestMigration } from "@/server/health";

export async function getSystemStatus(ctx: RequestContext) {
  authorize(ctx.auth, "system.view");
  const [health, migration, runs] = await Promise.all([
    checkHealth(),
    latestMigration(),
    db.opsRun.findMany({ orderBy: { startedAt: "desc" }, take: 20, select: { id: true, kind: true, status: true, startedAt: true, finishedAt: true } }),
  ]);
  return { health, migration, runs };
}

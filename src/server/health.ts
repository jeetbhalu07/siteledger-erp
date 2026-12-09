import "server-only";
import { db } from "./db";
import { storage } from "./files/storage";

export type ComponentHealth = { ok: boolean; latencyMs: number; detail?: string };

async function timed(fn: () => Promise<unknown>): Promise<ComponentHealth> {
  const start = performance.now();
  try {
    await fn();
    return { ok: true, latencyMs: Math.round(performance.now() - start) };
  } catch (e) {
    return { ok: false, latencyMs: Math.round(performance.now() - start), detail: e instanceof Error ? e.name : "error" };
  }
}

export async function checkHealth() {
  const [database, fileStorage, jobs] = await Promise.all([
    timed(() => db.$queryRaw`SELECT 1`),
    timed(() => storage().check()),
    timed(async () => {
      const rows = await db.$queryRaw<{ ok: boolean }[]>`SELECT to_regclass('pgboss.job') IS NOT NULL AS ok`;
      if (!rows[0]?.ok) throw new Error("job schema missing");
    }),
  ]);
  return { ok: database.ok && fileStorage.ok, database, storage: fileStorage, jobs };
}

export async function latestMigration(): Promise<string | null> {
  const rows = await db.$queryRaw<{ migration_name: string }[]>`
    SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 1`;
  return rows[0]?.migration_name ?? null;
}

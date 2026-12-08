import { NextResponse } from "next/server";
import { connection } from "next/server";
import { checkHealth } from "@/server/health";

/** Liveness/readiness probe. Reveals component status only — no versions, hosts or errors. */
export async function GET() {
  await connection();
  const h = await checkHealth();
  return NextResponse.json(
    { status: h.ok ? "ok" : "degraded", database: h.database.ok, storage: h.storage.ok, jobs: h.jobs.ok },
    { status: h.ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}

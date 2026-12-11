import { NextResponse } from "next/server";
import { isSameOrigin } from "@/server/security/origin";
import { syncOfflineEntryAction } from "@/features/offline/actions";

/**
 * Sync endpoint of the offline queue (Package 5, ADR-0041). A thin JSON wrapper around `syncOfflineEntryAction`, which
 * runs the full defineAction pipeline (session → Zod → permission → RLS transaction → audit). This route adds the
 * same-origin check (CSRF) and plain HTTP status codes, so the queue can tell "sign in again" from "no connection".
 */
const STATUS: Record<string, number> = { UNAUTHENTICATED: 401, FORBIDDEN: 403, NOT_FOUND: 404, CONFLICT: 409, VALIDATION: 422, RATE_LIMITED: 429, STEP_UP_REQUIRED: 403 };
const NO_STORE = { "cache-control": "no-store" };

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ ok: false, error: { code: "FORBIDDEN", messageKey: "FORBIDDEN" } }, { status: 403, headers: NO_STORE });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: { code: "VALIDATION", messageKey: "VALIDATION" } }, { status: 422, headers: NO_STORE });
  }
  const r = await syncOfflineEntryAction(body as never);
  if (r.ok) return NextResponse.json(r, { headers: NO_STORE });
  return NextResponse.json(r, { status: STATUS[r.error.code] ?? (r.error.code === "INTERNAL" ? 500 : 400), headers: NO_STORE });
}

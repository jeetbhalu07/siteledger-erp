import { NextResponse } from "next/server";
import { getRequestContext } from "@/server/auth/session";
import { AppError } from "@/server/authz/errors";
import { uploadFile } from "@/server/files/service";
import { MAX_UPLOAD_BYTES } from "@/server/files/purposes";
import { isSameOrigin } from "@/server/security/origin";
import { requestInfoFrom } from "@/server/security/request-info";
import { hitRateLimit } from "@/server/security/rate-limit";
import { logger } from "@/server/logger";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const STATUS: Record<string, number> = { UNAUTHENTICATED: 401, FORBIDDEN: 403, NOT_FOUND: 404, CONFLICT: 409, VALIDATION: 422, RATE_LIMITED: 429 };

export async function POST(request: Request) {
  try {
    if (!isSameOrigin(request)) throw new AppError("FORBIDDEN");
    const ctx = await getRequestContext();
    if (!ctx) throw new AppError("UNAUTHENTICATED");
    if (ctx.session.user.mustChangePassword || ctx.mfaSetupRequired) throw new AppError("FORBIDDEN");
    const length = Number(request.headers.get("content-length") ?? "0");
    if (length > MAX_UPLOAD_BYTES + 64 * 1024) throw new AppError("VALIDATION", "files.tooLarge");
    if (!(await hitRateLimit(`upload:${ctx.auth.userId}`, 60, 10 * 60)).allowed) throw new AppError("RATE_LIMITED");

    const form = await request.formData();
    const file = form.get("file");
    const purpose = String(form.get("purpose") ?? "");
    // Optional upload id from the offline queue (ADR-0041): a repeat returns the same file instead of a copy.
    const rawKey = form.get("clientKey");
    const clientKey = typeof rawKey === "string" && rawKey ? rawKey : null;
    if (clientKey !== null && !UUID.test(clientKey)) throw new AppError("VALIDATION", "files.badType");
    if (!(file instanceof File)) throw new AppError("VALIDATION", "files.badType");
    if (file.size > MAX_UPLOAD_BYTES) throw new AppError("VALIDATION", "files.tooLarge");
    const result = await uploadFile(
      ctx.auth,
      { purpose, fileName: file.name, bytes: Buffer.from(await file.arrayBuffer()), clientKey },
      requestInfoFrom(request.headers),
    );
    return NextResponse.json({ ok: true, data: result }, { status: 201 });
  } catch (e) {
    if (e instanceof AppError) {
      return NextResponse.json({ ok: false, error: { code: e.code, messageKey: e.messageKey } }, { status: STATUS[e.code] ?? 400 });
    }
    logger.error({ err: e }, "upload failed");
    return NextResponse.json({ ok: false, error: { code: "INTERNAL", messageKey: "INTERNAL" } }, { status: 500 });
  }
}

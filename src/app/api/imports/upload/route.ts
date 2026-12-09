import { NextResponse } from "next/server";
import { getRequestContext } from "@/server/auth/session";
import { AppError } from "@/server/authz/errors";
import { authorize } from "@/server/authz/authorize";
import { withTenantTx } from "@/server/db";
import { isSameOrigin } from "@/server/security/origin";
import { requestInfoFrom } from "@/server/security/request-info";
import { hitRateLimit } from "@/server/security/rate-limit";
import { logger } from "@/server/logger";
import { MAX_IMPORT_BYTES, stageImport } from "@/modules/imports/service";
import { IMPORT_FIELDS, type ImportKindKey } from "@/modules/imports/spec";

/**
 * Stages a CSV / XLSX file for review (nothing reaches the ledger). The file content is parsed as plain cell values:
 * the type is checked by content (an .xlsx must be a zip with a worksheet, a .csv must be valid UTF-8), formulas and
 * macros are never evaluated, the size and row count are capped, and only the parsed cells plus the file's SHA-256
 * are kept (the original file is not stored, so there is no attachment to protect).
 */

const STATUS: Record<string, number> = { UNAUTHENTICATED: 401, FORBIDDEN: 403, NOT_FOUND: 404, VALIDATION: 422, CONFLICT: 409, RATE_LIMITED: 429 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const YMD = /^\d{4}-\d{2}-\d{2}$/u;

function sniffOk(name: string, bytes: Uint8Array) {
  const lower = name.toLowerCase();
  if (lower.endsWith(".xlsx")) return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04; // zip
  if (lower.endsWith(".csv")) return !bytes.slice(0, 4096).includes(0); // text, not binary
  return false;
}

export async function POST(request: Request) {
  try {
    if (!isSameOrigin(request)) throw new AppError("FORBIDDEN");
    const ctx = await getRequestContext();
    if (!ctx) throw new AppError("UNAUTHENTICATED");
    if (ctx.session.user.mustChangePassword || ctx.mfaSetupRequired) throw new AppError("FORBIDDEN");
    authorize(ctx.auth, "import.run");
    const length = Number(request.headers.get("content-length") ?? "0");
    if (length > MAX_IMPORT_BYTES + 64 * 1024) throw new AppError("VALIDATION", "import_file_too_large");
    if (!(await hitRateLimit(`import:${ctx.auth.userId}`, 30, 10 * 60)).allowed) throw new AppError("RATE_LIMITED");

    const form = await request.formData();
    const file = form.get("file");
    const sourceId = String(form.get("sourceId") ?? "");
    const kind = String(form.get("kind") ?? "") as ImportKindKey;
    const asOf = String(form.get("asOfDate") ?? "");
    if (!(file instanceof File) || file.size === 0) throw new AppError("VALIDATION", "import_file_empty");
    if (file.size > MAX_IMPORT_BYTES) throw new AppError("VALIDATION", "import_file_too_large");
    if (!UUID.test(sourceId)) throw new AppError("VALIDATION", "import_source_required");
    if (!Object.hasOwn(IMPORT_FIELDS, kind)) throw new AppError("VALIDATION", "import_file_type");
    if (asOf && !YMD.test(asOf)) throw new AppError("VALIDATION", "import_as_of_required");
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!sniffOk(file.name, bytes)) throw new AppError("VALIDATION", "import_file_type");

    const info = requestInfoFrom(request.headers);
    const result = await withTenantTx({ orgId: ctx.auth.orgId, userId: ctx.auth.userId }, (tx) =>
      stageImport(tx, { orgId: ctx.auth.orgId, userId: ctx.auth.userId, ip: info.ip, userAgent: info.userAgent, requestId: info.requestId }, {
        sourceId, kind, fileName: file.name.replace(/[\\/\x00-\x1f]/gu, "_").slice(0, 200), bytes, asOfDate: asOf || null,
      }));
    return NextResponse.json({ ok: true, data: { id: result.batch.id, missingFields: result.missingFields } }, { status: 201 });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ ok: false, error: { code: e.code, messageKey: e.messageKey } }, { status: STATUS[e.code] ?? 400 });
    logger.error({ err: e }, "import upload failed");
    return NextResponse.json({ ok: false, error: { code: "INTERNAL", messageKey: "INTERNAL" } }, { status: 500 });
  }
}

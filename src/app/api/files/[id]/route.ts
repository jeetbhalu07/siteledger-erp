import { getRequestContext } from "@/server/auth/session";
import { AppError } from "@/server/authz/errors";
import { readFile } from "@/server/files/service";
import { logger } from "@/server/logger";
import { requestInfoFrom } from "@/server/security/request-info";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

export async function GET(request: Request, { params }: RouteContext<"/api/files/[id]">) {
  const { id } = await params;
  try {
    if (!UUID.test(id)) throw new AppError("NOT_FOUND");
    const ctx = await getRequestContext();
    if (!ctx) throw new AppError("UNAUTHENTICATED");
    const file = await readFile(ctx.auth, id, requestInfoFrom(request.headers));
    const inline = file.mime.startsWith("image/");
    return new Response(new Uint8Array(file.bytes), {
      headers: {
        "Content-Type": file.mime,
        "Content-Length": String(file.bytes.length),
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch (e) {
    if (e instanceof AppError) return new Response(null, { status: e.code === "UNAUTHENTICATED" ? 401 : 404 });
    logger.error({ err: e }, "file read failed");
    return new Response(null, { status: 500 });
  }
}

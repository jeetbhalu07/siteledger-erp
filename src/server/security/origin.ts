import "server-only";
import { env } from "../env";

/** CSRF defence for cookie-authenticated route handlers that change state. */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const allowed = new URL(env().APP_URL).origin;
  if (origin === allowed) return true;
  // Also accept the origin the request was actually made to (e.g. LAN address in development).
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const proto = request.headers.get("x-forwarded-proto") ?? new URL(request.url).protocol.replace(":", "");
  return env().NODE_ENV !== "production" && !!host && origin === `${proto}://${host}`;
}

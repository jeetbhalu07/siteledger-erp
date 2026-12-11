import createIntlMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { routing } from "./i18n/routing";

const intl = createIntlMiddleware(routing);
const SESSION_COOKIES = ["authjs.session-token", "__Secure-authjs.session-token"];
// "offline": the page shown by the service worker without a connection; it holds no personal data (ADR-0041).
const PUBLIC_PATHS = new Set(["login", "offline"]);

/**
 * Locale routing + an optimistic redirect to the login page when no session cookie exists.
 * This is NOT the security boundary: every page, action and route re-validates the session
 * against the database (src/server/auth/session.ts).
 */
/**
 * Cross-site server-action POSTs (Origin host ≠ forwarded host / host — the same comparison Next.js makes) are
 * answered 403 here. Next.js would also refuse them, but with a 500 that pollutes the error logs (audit F-07).
 * Requests without an Origin header are left to Next.js' own handling.
 */
function isCrossOriginAction(request: NextRequest) {
  if (request.method !== "POST" || !request.headers.has("next-action")) return false;
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || request.headers.get("host");
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}

export function proxy(request: NextRequest) {
  if (isCrossOriginAction(request)) return new NextResponse("Forbidden", { status: 403 });
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
  request.headers.set("x-request-id", requestId);

  const [, maybeLocale, section] = request.nextUrl.pathname.split("/");
  const locale = routing.locales.includes(maybeLocale as never) ? maybeLocale : null;
  const hasSession = SESSION_COOKIES.some((c) => request.cookies.has(c));

  if (locale && !hasSession && !PUBLIC_PATHS.has(section ?? "")) {
    const url = request.nextUrl.clone();
    url.pathname = `/${locale}/login`;
    url.search = "";
    return NextResponse.redirect(url);
  }
  const response = intl(request);
  response.headers.set("x-request-id", requestId);
  return response;
}

export const config = {
  matcher: ["/((?!api|_next|_vercel|favicon.ico|robots.txt|.*\\..*).*)"],
};

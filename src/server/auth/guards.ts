import "server-only";
import { notFound } from "next/navigation";
import { redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { getRequestContext, type RequestContext } from "./session";
import { can } from "../authz/authorize";
import type { Permission } from "../authz/permissions";

/** For pages: returns the context or redirects to login / account setup. */
export async function requirePageContext(locale: Locale, opts: { allowSetup?: boolean } = {}): Promise<RequestContext> {
  const ctx = await getRequestContext();
  if (!ctx) return redirect({ href: "/login", locale });
  if (!opts.allowSetup && (ctx.session.user.mustChangePassword || ctx.mfaSetupRequired)) {
    return redirect({ href: "/setup", locale });
  }
  return ctx;
}

/** Pages the user may not open look exactly like pages that do not exist. */
export function requirePagePermission(ctx: RequestContext, permission: Permission): void {
  if (!can(ctx.auth, permission)) notFound();
}

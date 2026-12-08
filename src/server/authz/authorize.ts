import type { Permission } from "./permissions";
import { AppError } from "./errors";

/** Everything authorization needs about the current request. Built once per request. */
export type AuthContext = {
  userId: string;
  sessionId: string;
  orgId: string;
  membershipId: string;
  permissions: ReadonlySet<Permission>;
  allSites: boolean;
  siteIds: readonly string[];
  stepUpAt: Date | null;
};

export function can(ctx: Pick<AuthContext, "permissions">, permission: Permission): boolean {
  return ctx.permissions.has(permission);
}

export function authorize(ctx: Pick<AuthContext, "permissions">, permission: Permission): void {
  if (!ctx.permissions.has(permission)) throw new AppError("FORBIDDEN");
}

export function canAccessSite(ctx: Pick<AuthContext, "allSites" | "siteIds">, siteId: string): boolean {
  return ctx.allSites || ctx.siteIds.includes(siteId);
}

export function assertSiteAccess(ctx: Pick<AuthContext, "allSites" | "siteIds">, siteId: string): void {
  if (!canAccessSite(ctx, siteId)) throw new AppError("FORBIDDEN");
}

/**
 * Prisma `where` fragment restricting a site-linked model to the sites the user may see.
 * `field` is the column holding the site id ("id" for the Site model itself).
 * Organization isolation is enforced separately by row-level security.
 */
export function siteScopeWhere<F extends string>(
  ctx: Pick<AuthContext, "allSites" | "siteIds">,
  field: F,
): Record<F, { in: string[] }> | Record<string, never> {
  if (ctx.allSites) return {};
  return { [field]: { in: [...ctx.siteIds] } } as Record<F, { in: string[] }>;
}

export const STEP_UP_MAX_AGE_MINUTES = 10;

export function assertRecentAuth(ctx: Pick<AuthContext, "stepUpAt">, now = new Date()): void {
  if (!ctx.stepUpAt || now.getTime() - ctx.stepUpAt.getTime() > STEP_UP_MAX_AGE_MINUTES * 60_000) {
    throw new AppError("STEP_UP_REQUIRED");
  }
}

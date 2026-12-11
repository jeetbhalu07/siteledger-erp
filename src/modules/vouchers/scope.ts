import type { Prisma } from "@/generated/prisma/client";
import type { AuthContext } from "@/server/authz/authorize";

/**
 * Which entries a user may see. Organization isolation is RLS; on top of that, users limited to some sites see only
 * entries they prepared or entries with a line on one of their sites (office entries without a site stay hidden).
 */
export function voucherScope(auth: Pick<AuthContext, "allSites" | "siteIds" | "userId">): Prisma.VoucherWhereInput {
  if (auth.allSites) return {};
  const sites = [...auth.siteIds];
  return { OR: [{ createdById: auth.userId }, { siteId: { in: sites } }, { lines: { some: { siteId: { in: sites } } } }] };
}

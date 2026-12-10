import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { AuthContext } from "@/server/authz/authorize";
import type { Tx } from "@/server/db";
import { AppError } from "@/server/authz/errors";

/**
 * Which entries a user may see. Organization isolation is RLS; on top of that, users limited to some sites see only
 * entries they prepared or entries with a line on one of their sites (office entries without a site stay hidden).
 */
export function voucherScope(auth: Pick<AuthContext, "allSites" | "siteIds" | "userId">): Prisma.VoucherWhereInput {
  if (auth.allSites) return {};
  const sites = [...auth.siteIds];
  return { OR: [{ createdById: auth.userId }, { siteId: { in: sites } }, { lines: { some: { siteId: { in: sites } } } }] };
}

/** Throws NOT_FOUND (never FORBIDDEN, so ids are not confirmed) when the entry is outside the user's scope. */
export async function assertVoucherInScope(tx: Tx, auth: Pick<AuthContext, "allSites" | "siteIds" | "userId" | "orgId">, id: string) {
  if (auth.allSites) return;
  const n = await tx.voucher.count({ where: { id, organizationId: auth.orgId, ...voucherScope(auth) } });
  if (!n) throw new AppError("NOT_FOUND");
}

/** Site ids used in an entry payload (single site or per-line sites). */
export function payloadSiteIds(payload: Record<string, unknown>): string[] {
  const out: string[] = [];
  if (typeof payload.siteId === "string" && payload.siteId) out.push(payload.siteId);
  if (Array.isArray(payload.lines)) for (const l of payload.lines) if (l && typeof l === "object" && typeof (l as { siteId?: unknown }).siteId === "string" && (l as { siteId: string }).siteId) out.push((l as { siteId: string }).siteId);
  return out;
}

import "server-only";
import type { AuthContext } from "@/server/authz/authorize";
import type { Tx } from "@/server/db";
import { AppError } from "@/server/authz/errors";
import { voucherScope } from "@/modules/vouchers/scope";

export { voucherScope };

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

/**
 * Supervisor cash is default-deny on every path that moves money (ADR-0037): approving, recording or reversing an entry
 * that uses someone else's supervisor cash needs a user who sees every site. Drafts are already checked when made or
 * changed (voucher service); this repeats the check for the person acting now, since earlier checks are not
 * authorization for them.
 */
export async function assertCustodyForVoucher(tx: Tx, auth: Pick<AuthContext, "allSites" | "membershipId" | "orgId">, id: string) {
  if (auth.allSites) return;
  const n = await tx.voucherLine.count({
    where: { organizationId: auth.orgId, voucherId: id, account: { custodianMembershipId: { not: null }, NOT: { custodianMembershipId: auth.membershipId } } },
  });
  if (n) throw new AppError("FORBIDDEN", "cash_custody_not_yours");
}

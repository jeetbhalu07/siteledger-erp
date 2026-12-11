import type { AuthContext } from "@/server/authz/authorize";
import { can } from "@/server/authz/authorize";

/**
 * Which cash and bank accounts a user may see in the Rojmel (P2-M8/P2-M9, ADR-0037/0040).
 * - People who see every site and may read finance figures see every cash and bank account.
 * - Everyone else sees only the cash accounts they hold themselves (supervisor cash).
 * Organization isolation is RLS; this is the layer on top.
 */
type Who = Pick<AuthContext, "allSites" | "membershipId" | "permissions">;

export function seesAllMoneyAccounts(auth: Who): boolean {
  return auth.allSites && can(auth, "reports.finance.read");
}

/** Prisma filter for the money accounts this user may see. */
export function visibleMoneyAccountWhere(auth: Who): { custodianMembershipId?: string } {
  return seesAllMoneyAccounts(auth) ? {} : { custodianMembershipId: auth.membershipId };
}

export function canSeeMoneyAccount(auth: Who, account: { custodianMembershipId: string | null }): boolean {
  return seesAllMoneyAccounts(auth) || (account.custodianMembershipId !== null && account.custodianMembershipId === auth.membershipId);
}

/**
 * Whether a user may record an entry that moves money in or out of this account. Shared office accounts keep their
 * existing rule (anyone who may create entries); a supervisor cash account is used only by its holder or by someone
 * who sees every site.
 */
export function canUseMoneyAccount(auth: Pick<AuthContext, "allSites" | "membershipId">, account: { custodianMembershipId: string | null }): boolean {
  return account.custodianMembershipId === null || auth.allSites || account.custodianMembershipId === auth.membershipId;
}

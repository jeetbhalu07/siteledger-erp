import "server-only";
import { withTenantTx, type Tx } from "@/server/db";
import type { RequestContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { istDateString } from "@/lib/dates";
import { isActivated } from "@/modules/setup/service";
import { seesAllMoneyAccounts, visibleMoneyAccountWhere } from "@/modules/cash/access";
import { custodyEnabled } from "@/modules/cash/service";
import { custodySummary, dayCloseHistory, rojmelDay, type MoneyScope } from "@/modules/reports/metrics/rojmel";
import { voucherScope } from "@/modules/vouchers/scope";

/**
 * Page data for the Daily Rojmel, cash counts and supervisor cash (P2-M8/P2-M9). Every money figure comes from the
 * metric registry (`metrics/rojmel.ts`); this file only decides what the user may see.
 */
const tenant = <T,>(ctx: RequestContext, fn: (tx: Tx, orgId: string) => Promise<T>) =>
  withTenantTx({ orgId: ctx.auth.orgId, userId: ctx.auth.userId }, (tx) => fn(tx, ctx.auth.orgId));

/** Money accounts this user may see: everything, or only the cash accounts they hold. */
async function scopeOf(tx: Tx, ctx: RequestContext): Promise<MoneyScope> {
  if (seesAllMoneyAccounts(ctx.auth)) return "all";
  const own = await tx.account.findMany({ where: { organizationId: ctx.auth.orgId, isGroup: false, ...visibleMoneyAccountWhere(ctx.auth) }, select: { id: true } });
  return own.map((a) => a.id);
}

const shift = (ymd: string, days: number) => {
  const d = new Date(`${ymd}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export async function rojmelData(ctx: RequestContext, opts: { date: string; accountId: string | null; siteId: string | null }) {
  return tenant(ctx, async (tx, orgId) => {
    const scope = await scopeOf(tx, ctx);
    const sites = await tx.site.findMany({
      where: { organizationId: orgId, ...(ctx.auth.allSites ? {} : { id: { in: [...ctx.auth.siteIds] } }) },
      orderBy: { code: "asc" }, select: { id: true, code: true, name: true, nameGu: true },
    });
    const siteId = opts.siteId && sites.some((s) => s.id === opts.siteId) ? opts.siteId : null;
    const [day, activated, filterAccounts] = await Promise.all([
      rojmelDay(tx, orgId, { date: opts.date, scope, accountId: opts.accountId, siteId, pendingWhere: voucherScope(ctx.auth), showParty: can(ctx.auth, "party.read") }),
      isActivated(tx, orgId),
      tx.account.findMany({
        where: { organizationId: orgId, groupKey: { in: ["cash", "bank"] }, isGroup: false, book: { kind: "BUSINESS" }, ...(scope === "all" ? {} : { id: { in: scope } }) },
        orderBy: { code: "asc" }, select: { id: true, name: true, nameGu: true, groupKey: true },
      }),
    ]);
    const today = istDateString(new Date());
    return {
      ...day, activated, today, siteId, sites, filterAccounts, seesAll: scope === "all",
      prev: shift(opts.date, -1), next: opts.date < today ? shift(opts.date, 1) : null,
      canCount: can(ctx.auth, "cash.close") && activated && opts.date <= today,
      canReview: can(ctx.auth, "cash.close.review"),
      canOpenEntries: can(ctx.auth, "voucher.read"),
    };
  });
}

export async function dayClosesData(ctx: RequestContext, opts: { accountId: string | null; status: "SUBMITTED" | "REVIEWED" | "REOPENED" | null }) {
  return tenant(ctx, async (tx, orgId) => {
    const scope = await scopeOf(tx, ctx);
    const [rows, accounts] = await Promise.all([
      dayCloseHistory(tx, orgId, { scope, accountId: opts.accountId, status: opts.status }),
      tx.account.findMany({
        where: { organizationId: orgId, groupKey: "cash", isGroup: false, book: { kind: "BUSINESS" }, ...(scope === "all" ? {} : { id: { in: scope } }) },
        orderBy: { code: "asc" }, select: { id: true, name: true, nameGu: true },
      }),
    ]);
    return { rows, accounts, canReview: can(ctx.auth, "cash.close.review"), userId: ctx.auth.userId };
  });
}

export async function custodyData(ctx: RequestContext, opts: { from: string; to: string }) {
  return tenant(ctx, async (tx, orgId) => {
    const scope = await scopeOf(tx, ctx);
    const canManage = can(ctx.auth, "cashbank.manage");
    const [summary, enabled, members, cashOptions] = await Promise.all([
      custodySummary(tx, orgId, { ...opts, scope }),
      custodyEnabled(tx, orgId),
      canManage
        ? tx.membership.findMany({
          where: { organizationId: orgId, isActive: true, custodyAccounts: { none: {} } },
          select: { id: true, user: { select: { name: true } }, roles: { select: { role: { select: { name: true, nameGu: true } } } } },
          orderBy: { createdAt: "asc" },
        })
        : Promise.resolve([]),
      // Shared office cash/bank accounts to give cash from or return it to.
      tx.account.findMany({
        where: { organizationId: orgId, groupKey: { in: ["cash", "bank"] }, isGroup: false, status: "ACTIVE", custodianMembershipId: null, book: { kind: "BUSINESS" } },
        orderBy: { code: "asc" }, select: { id: true },
      }),
    ]);
    return {
      ...summary, enabled, canManage, seesAll: scope === "all",
      canSetPolicy: can(ctx.auth, "accounting.policy.manage"),
      canGive: can(ctx.auth, "voucher.create") && ctx.auth.allSites && cashOptions.length > 0,
      canReturnOwn: can(ctx.auth, "voucher.create") && cashOptions.length > 0,
      membershipId: ctx.auth.membershipId,
      members: members.map((m) => ({ id: m.id, name: m.user.name, roles: m.roles.map((r) => r.role) })),
    };
  });
}

import "server-only";
import { withTenantTx } from "@/server/db";
import type { RequestContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { istDateString } from "@/lib/dates";
import { moneyString } from "@/lib/money";
import { isMoneyGroup } from "@/modules/coa/groups";
import { getSetupStatus } from "@/modules/setup/service";
import { intentAvailability, payloadFromVoucher } from "@/modules/vouchers/service";
import { approvalHints } from "@/modules/approvals/service";
import { voucherScope } from "./scope";

/** How many category buttons and recent entries the quick-entry screen shows (a display choice, not a business rule). */
const CHIPS = 8;
const RECENT = 10;
const QUICK = ["MONEY_IN", "MONEY_OUT", "TRANSFER"] as const;

/**
 * Data for quick entry v2 (P2-M5). Everything is limited to what the user may use: their sites, categories that are
 * not restricted (unless they see all sites), active parties, usable money accounts, and their own recent entries.
 * Defaults (site, money account) are conveniences from the user's last entries, never policies.
 */
export async function quickEntryData(ctx: RequestContext, opts: { repeatId?: string | null; from?: string | null; to?: string | null } = {}) {
  return withTenantTx({ orgId: ctx.auth.orgId, userId: ctx.auth.userId }, async (tx) => {
    const orgId = ctx.auth.orgId;
    const siteWhere = ctx.auth.allSites ? {} : { id: { in: [...ctx.auth.siteIds] } };
    const [accounts, sites, categories, parties, setup, avail, hints, mine] = await Promise.all([
      // Supervisor cash accounts are offered only to their holder (or to people who see every site; ADR-0037).
      tx.account.findMany({ where: { organizationId: orgId, status: "ACTIVE", isGroup: false, book: { kind: "BUSINESS" },
        ...(ctx.auth.allSites ? {} : { OR: [{ custodianMembershipId: null }, { custodianMembershipId: ctx.auth.membershipId }] }) }, orderBy: { code: "asc" },
        select: { id: true, code: true, name: true, nameGu: true, groupKey: true, custodianMembershipId: true } }),
      tx.site.findMany({ where: { organizationId: orgId, status: { in: ["UPCOMING", "ACTIVE", "ON_HOLD"] }, ...siteWhere }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true, nameGu: true } }),
      tx.entryCategory.findMany({
        where: { organizationId: orgId, isActive: true, ...(ctx.auth.allSites ? {} : { restricted: false }) },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: { id: true, name: true, nameGu: true, direction: true, status: true, requiresSite: true },
      }),
      tx.party.findMany({ where: { organizationId: orgId, isActive: true }, orderBy: { name: "asc" }, take: 500, select: { id: true, code: true, name: true, nameGu: true, kinds: true } }),
      getSetupStatus(tx, orgId), intentAvailability(tx, orgId), approvalHints(tx, orgId),
      tx.voucher.findMany({
        where: { organizationId: orgId, createdById: ctx.auth.userId, intent: { in: [...QUICK] }, status: { not: "CANCELLED" }, ...voucherScope(ctx.auth) },
        orderBy: { createdAt: "desc" }, take: 40,
        select: {
          id: true, intent: true, status: true, voucherDate: true, totalAmount: true, categoryId: true, siteId: true, partyId: true, paymentMode: true, narration: true,
          category: { select: { name: true, nameGu: true } }, site: { select: { code: true } }, party: { select: { name: true, nameGu: true } },
          lines: { select: { accountId: true, debit: true, credit: true } },
        },
      }),
    ]);
    const money = accounts.filter((a) => isMoneyGroup(a.groupKey));
    const siteIds = new Set(sites.map((s) => s.id));
    const recentCategoryIds = [...new Set(mine.map((v) => v.categoryId).filter((x): x is string => !!x))];
    const rank = (id: string) => {
      const i = recentCategoryIds.indexOf(id);
      return i === -1 ? Number.MAX_SAFE_INTEGER : i;
    };
    const ordered = [...categories].sort((a, b) => rank(a.id) - rank(b.id));
    const lastSite = mine.find((v) => v.siteId && siteIds.has(v.siteId))?.siteId ?? (sites.length === 1 ? sites[0]!.id : "");
    const moneyIds = new Set(money.map((m) => m.id));
    // A supervisor's own cash account comes first when they have not used another cash account yet.
    const ownCash = money.find((m) => m.custodianMembershipId === ctx.auth.membershipId)?.id ?? null;
    const lastMoney = (group: "cash" | "bank") =>
      mine.flatMap((v) => v.lines.map((l) => l.accountId)).find((id) => moneyIds.has(id) && money.find((m) => m.id === id)?.groupKey === group) ?? (group === "cash" ? ownCash : null);
    // Give cash / return cash links pre-fill a transfer (only with accounts this user may use).
    const pick = (id: string | null | undefined) => (id && moneyIds.has(id) ? id : null);

    let repeat: { id: string; intent: string; payload: Record<string, unknown> } | null = null;
    if (opts.repeatId) {
      const v = await tx.voucher.findFirst({
        where: { id: opts.repeatId, organizationId: orgId, intent: { in: [...QUICK] }, status: { notIn: ["DRAFT", "CANCELLED"] }, ...voucherScope(ctx.auth) },
        include: { lines: { orderBy: { lineNo: "asc" } } },
      });
      const p = v ? payloadFromVoucher(v) : null;
      if (v && p) repeat = { id: v.id, intent: v.intent, payload: p as Record<string, unknown> };
    }

    return {
      today: istDateString(new Date()),
      activated: setup.activated,
      needsApproval: hints.byPolicy,
      approvalHints: hints,
      canPost: can(ctx.auth, "voucher.post"),
      canAttach: can(ctx.auth, "voucher.create"),
      canFinish: setup.activated && (hints.byPolicy || hints.rules.length > 0 || can(ctx.auth, "voucher.post")),
      canManageCategories: can(ctx.auth, "category.manage"),
      canAddParty: can(ctx.auth, "party.manage"),
      transferEnabled: avail.TRANSFER.enabled,
      money: money.map((m) => ({ id: m.id, code: m.code, name: m.name, nameGu: m.nameGu ?? "", kind: m.groupKey as "cash" | "bank", held: m.custodianMembershipId !== null })),
      transferPrefill: { fromAccountId: pick(opts.from), toAccountId: pick(opts.to) },
      defaults: { siteId: lastSite, cash: lastMoney("cash"), bank: lastMoney("bank") },
      sites: sites.map((s) => ({ ...s, nameGu: s.nameGu ?? "" })),
      categories: ordered.map((c) => ({ id: c.id, name: c.name, nameGu: c.nameGu ?? "", direction: c.direction, approved: c.status === "APPROVED", requiresSite: c.requiresSite, recent: recentCategoryIds.includes(c.id) })),
      chips: CHIPS,
      parties: parties.map((p) => ({ id: p.id, code: p.code, name: p.name, nameGu: p.nameGu ?? "", kinds: p.kinds as string[] })),
      recent: mine.slice(0, RECENT).map((v) => ({
        id: v.id, intent: v.intent, status: v.status, date: v.voucherDate.toISOString().slice(0, 10), amount: moneyString(v.totalAmount),
        category: v.category ? { name: v.category.name, nameGu: v.category.nameGu ?? "" } : null, site: v.site?.code ?? null,
        party: v.party ? { name: v.party.name, nameGu: v.party.nameGu ?? "" } : null, note: v.narration ?? "",
        canRepeat: v.status !== "DRAFT",
      })),
      repeat,
    };
  });
}

export type QuickEntryData = Awaited<ReturnType<typeof quickEntryData>>;

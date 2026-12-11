import "server-only";
import { withTenantTx } from "@/server/db";
import type { RequestContext } from "@/server/auth/session";
import { isMoneyGroup } from "@/modules/coa/groups";
import { recurringPayloadSchema } from "@/modules/recurring/schemas";
import { userNames } from "@/features/accounting/queries";
import { istDateString } from "@/lib/dates";

const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Recurring templates screen (recurring.manage): templates, their last dates, and what a template can use. */
export async function recurringData(ctx: RequestContext) {
  return withTenantTx({ orgId: ctx.auth.orgId, userId: ctx.auth.userId }, async (tx) => {
    const orgId = ctx.auth.orgId;
    const siteWhere = ctx.auth.allSites ? {} : { id: { in: [...ctx.auth.siteIds] } };
    const [templates, accounts, sites, categories, parties] = await Promise.all([
      tx.recurringTemplate.findMany({
        where: { organizationId: orgId, ...(ctx.auth.allSites ? {} : { OR: [{ siteId: null }, { siteId: { in: [...ctx.auth.siteIds] } }] }) },
        orderBy: [{ status: "asc" }, { name: "asc" }],
        include: { site: { select: { code: true, name: true } }, occurrences: { orderBy: { occurrenceDate: "desc" }, take: 5 } },
      }),
      tx.account.findMany({ where: { organizationId: orgId, status: "ACTIVE", isGroup: false, book: { kind: "BUSINESS" } }, orderBy: { code: "asc" }, select: { id: true, name: true, nameGu: true, groupKey: true } }),
      tx.site.findMany({ where: { organizationId: orgId, status: { in: ["UPCOMING", "ACTIVE", "ON_HOLD"] }, ...siteWhere }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } }),
      tx.entryCategory.findMany({ where: { organizationId: orgId, isActive: true, ...(ctx.auth.allSites ? {} : { restricted: false }) }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, nameGu: true, direction: true, status: true } }),
      tx.party.findMany({ where: { organizationId: orgId, isActive: true }, orderBy: { name: "asc" }, take: 500, select: { id: true, code: true, name: true, nameGu: true } }),
    ]);
    const names = await userNames(tx, templates.map((t) => t.createdById));
    const catName = new Map(categories.map((c) => [c.id, { name: c.name, nameGu: c.nameGu ?? "" }]));
    return {
      today: istDateString(new Date()),
      userId: ctx.auth.userId,
      templates: templates.map((t) => {
        const p = recurringPayloadSchema.safeParse(t.payload);
        return {
          id: t.id, version: t.version, name: t.name, intent: t.intent as "MONEY_OUT" | "MONEY_IN", status: t.status, frequency: t.frequency,
          dayOfMonth: t.dayOfMonth, weekday: t.weekday, startDate: ymd(t.startDate)!, endDate: ymd(t.endDate), nextRunDate: ymd(t.nextRunDate),
          payload: p.success ? p.data : null, site: t.site ? `${t.site.code} · ${t.site.name}` : null,
          category: p.success ? catName.get(p.data.categoryId) ?? null : null,
          preparedBy: names.get(t.createdById) ?? "", own: t.createdById === ctx.auth.userId,
          occurrences: t.occurrences.map((o) => ({ date: ymd(o.occurrenceDate)!, status: o.status, voucherId: o.voucherId, error: o.error })),
        };
      }),
      money: accounts.filter((a) => isMoneyGroup(a.groupKey)).map((a) => ({ id: a.id, name: a.name, nameGu: a.nameGu ?? "", kind: a.groupKey as "cash" | "bank" })),
      sites,
      categories: categories.map((c) => ({ id: c.id, name: c.name, nameGu: c.nameGu ?? "", direction: c.direction, approved: c.status === "APPROVED" })),
      parties: parties.map((p) => ({ ...p, nameGu: p.nameGu ?? "" })),
    };
  });
}

export type RecurringData = Awaited<ReturnType<typeof recurringData>>;

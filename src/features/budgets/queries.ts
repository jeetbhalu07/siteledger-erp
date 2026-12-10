import "server-only";
import { withTenantTx } from "@/server/db";
import type { RequestContext } from "@/server/auth/session";
import { can, canAccessSite } from "@/server/authz/authorize";
import { AppError } from "@/server/authz/errors";
import { istDateString } from "@/lib/dates";
import { moneyString } from "@/lib/money";
import { POLICIES } from "@/modules/setup/policy-registry";
import { getLatestPolicy } from "@/modules/setup/service";
import { latestApproved } from "@/modules/budgets/service";
import { budgetLevel, spentPercent } from "@/modules/budgets/levels";
import { siteSpendByCostHead } from "@/modules/reports/metrics/sites";

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/**
 * A site's budget screen (budget.read + access to the site; otherwise NOT_FOUND). Spending comes from the metric
 * registry (posted entries only); warning levels only when the owner has set them.
 */
export async function siteBudgetData(ctx: RequestContext, siteId: string) {
  // Budgets are commercial information: without budget.read (or the site) the answer is "not found".
  if (!can(ctx.auth, "budget.read") || !canAccessSite(ctx.auth, siteId)) throw new AppError("NOT_FOUND");
  return withTenantTx({ orgId: ctx.auth.orgId, userId: ctx.auth.userId }, async (tx) => {
    const orgId = ctx.auth.orgId;
    const site = await tx.site.findFirst({ where: { id: siteId, organizationId: orgId }, select: { id: true, code: true, name: true, nameGu: true } });
    if (!site) throw new AppError("NOT_FOUND");
    const today = istDateString(new Date());
    const [heads, revisions, current, spend, thresholds] = await Promise.all([
      tx.costHead.findMany({ where: { organizationId: orgId }, orderBy: [{ sortOrder: "asc" }, { code: "asc" }] }),
      tx.siteBudgetRevision.findMany({ where: { organizationId: orgId, siteId }, orderBy: { revisionNo: "desc" }, include: { lines: true } }),
      latestApproved(tx, orgId, siteId, today),
      siteSpendByCostHead(tx, orgId, siteId, { asOf: today }),
      getLatestPolicy(tx, orgId, "budget.warningThresholds"),
    ]);
    const people = await tx.user.findMany({
      where: { id: { in: [...new Set(revisions.flatMap((r) => [r.createdById, r.decidedById].filter((x): x is string => !!x)))] } },
      select: { id: true, name: true },
    });
    const nameOf = new Map(people.map((p) => [p.id, p.name]));
    const levels = thresholds ? thresholds.value : null;
    const headName = new Map(heads.map((h) => [h.id, h]));
    const rows = current
      ? current.lines.map((l) => {
        const budget = moneyString(l.amount);
        const spent = spend.byHead.get(l.costHeadId) ?? "0.00";
        const h = headName.get(l.costHeadId);
        return { costHeadId: l.costHeadId, code: h?.code ?? "", name: h?.name ?? "", nameGu: h?.nameGu ?? "", budget, spent, pct: spentPercent(spent, budget), level: budgetLevel(spent, budget, levels) };
      })
      : [];
    // Spending on cost heads without a budget line (or without a cost head) is shown, never hidden.
    const unbudgeted = [...spend.byHead.entries()]
      .filter(([id]) => !current || !current.lines.some((l) => l.costHeadId === id))
      .map(([id, spent]) => ({ costHeadId: id, code: id ? headName.get(id)?.code ?? "" : "", name: id ? headName.get(id)?.name ?? "" : "", nameGu: id ? headName.get(id)?.nameGu ?? "" : "", spent }));
    const currentTotal = current ? moneyString(current.totalAmount) : null;
    return {
      site: { ...site, nameGu: site.nameGu ?? "" },
      today,
      userId: ctx.auth.userId,
      canManage: can(ctx.auth, "budget.manage"),
      canApprove: can(ctx.auth, "budget.approve"),
      canSetLevels: can(ctx.auth, "business.setup"),
      levels, suggestedLevels: POLICIES["budget.warningThresholds"].suggestion,
      costHeads: heads.map((h) => ({ id: h.id, code: h.code, name: h.name, nameGu: h.nameGu ?? "", isActive: h.isActive })),
      current: current ? {
        id: current.id, revisionNo: current.revisionNo, effectiveFrom: ymd(current.effectiveFrom), total: currentTotal!, spent: spend.total,
        pct: spentPercent(spend.total, currentTotal!), level: budgetLevel(spend.total, currentTotal!, levels), rows,
      } : null,
      spentTotal: spend.total,
      unbudgeted,
      revisions: revisions.map((r) => ({
        id: r.id, version: r.version, revisionNo: r.revisionNo, status: r.status, effectiveFrom: ymd(r.effectiveFrom), reason: r.reason ?? "",
        total: moneyString(r.totalAmount), createdById: r.createdById, createdBy: nameOf.get(r.createdById) ?? "", decidedBy: r.decidedById ? nameOf.get(r.decidedById) ?? "" : "",
        decidedAt: r.decidedAt?.toISOString() ?? null, decisionNote: r.decisionNote ?? "",
        lines: r.lines.map((l) => ({ costHeadId: l.costHeadId, amount: moneyString(l.amount), note: l.note ?? "" })),
      })),
    };
  });
}

export type SiteBudgetData = Awaited<ReturnType<typeof siteBudgetData>>;

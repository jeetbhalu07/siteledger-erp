import "server-only";
import { withTenantTx } from "@/server/db";
import type { RequestContext } from "@/server/auth/session";
import { moneyString } from "@/lib/money";
import { approvalNeedsFor } from "@/modules/approvals/service";
import { getPolicy } from "@/modules/setup/service";
import { ENTRY_DOCUMENT } from "@/modules/attachments/service";
import { userNames } from "@/features/accounting/queries";
import { voucherScope } from "@/features/accounting/scope";

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** Entries waiting for approval that the user can see (site scope), oldest first (voucher.approve). */
export async function pendingApprovals(ctx: RequestContext) {
  return withTenantTx({ orgId: ctx.auth.orgId, userId: ctx.auth.userId }, async (tx) => {
    const orgId = ctx.auth.orgId;
    const rows = await tx.voucher.findMany({
      where: { organizationId: orgId, status: "PENDING_APPROVAL", ...voucherScope(ctx.auth) },
      orderBy: [{ submittedAt: "asc" }, { createdAt: "asc" }], take: 200,
      include: {
        lines: { select: { siteId: true } }, category: { select: { name: true, nameGu: true } },
        site: { select: { code: true, name: true } }, party: { select: { name: true, nameGu: true } },
      },
    });
    const docs = rows.length
      ? await tx.attachment.groupBy({ by: ["ownerId"], where: { organizationId: orgId, purpose: ENTRY_DOCUMENT, ownerType: "voucher", ownerId: { in: rows.map((r) => r.id) }, deletedAt: null }, _count: { _all: true } })
      : [];
    const docCount = new Map(docs.map((d) => [d.ownerId, d._count._all]));
    const names = await userNames(tx, rows.flatMap((r) => [r.createdById, r.submittedById]));
    const items = [];
    for (const r of rows) {
      const needs = await approvalNeedsFor(tx, orgId, r);
      items.push({
        id: r.id, intent: r.intent, date: ymd(r.voucherDate), amount: moneyString(r.totalAmount), narration: r.narration,
        category: r.category ? { name: r.category.name, nameGu: r.category.nameGu ?? "" } : null,
        site: r.site ? `${r.site.code} · ${r.site.name}` : null, party: r.party ? { name: r.party.name, nameGu: r.party.nameGu ?? "" } : null,
        preparedBy: names.get(r.createdById) ?? "", submittedAt: r.submittedAt?.toISOString() ?? null,
        own: r.createdById === ctx.auth.userId || r.submittedById === ctx.auth.userId,
        documents: docCount.get(r.id) ?? 0, requireDocument: needs.requireDocument, rules: needs.rules.map((x) => x.name), byPolicy: needs.byPolicy,
      });
    }
    return items;
  });
}

export type PendingApproval = Awaited<ReturnType<typeof pendingApprovals>>[number];

/** Approval rules screen (approval.rules.manage): rules plus the categories and sites they can point at. */
export async function approvalRulesData(ctx: RequestContext) {
  return withTenantTx({ orgId: ctx.auth.orgId, userId: ctx.auth.userId }, async (tx) => {
    const orgId = ctx.auth.orgId;
    const [rules, categories, sites, policy] = await Promise.all([
      tx.approvalRule.findMany({ where: { organizationId: orgId }, orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
        include: { category: { select: { name: true, nameGu: true } }, site: { select: { code: true, name: true } } } }),
      tx.entryCategory.findMany({ where: { organizationId: orgId, isActive: true }, orderBy: [{ direction: "desc" }, { name: "asc" }], select: { id: true, name: true, nameGu: true, direction: true } }),
      tx.site.findMany({ where: { organizationId: orgId, status: { not: "CLOSED" } }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } }),
      getPolicy(tx, orgId, "approval.vouchers"),
    ]);
    return {
      everyEntry: policy?.required === true,
      rules: rules.map((r) => ({
        id: r.id, version: r.version, name: r.name, intent: r.intent, minAmount: r.minAmount ? moneyString(r.minAmount) : null,
        categoryId: r.categoryId, siteId: r.siteId, requireDocument: r.requireDocument, isActive: r.isActive,
        category: r.category ? { name: r.category.name, nameGu: r.category.nameGu ?? "" } : null, site: r.site ? `${r.site.code} · ${r.site.name}` : null,
      })),
      categories: categories.map((c) => ({ ...c, nameGu: c.nameGu ?? "" })),
      sites,
    };
  });
}

export type ApprovalRulesData = Awaited<ReturnType<typeof approvalRulesData>>;

import "server-only";
import { withTenantTx } from "@/server/db";
import type { RequestContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { STARTER_CATEGORIES } from "@/modules/categories/starters";
import { categoryNameKey } from "@/modules/categories/schemas";

export type CategoryFilters = { q: string; direction: "" | "IN" | "OUT"; status: "" | "DRAFT" | "APPROVED" | "inactive" };

export function categoryFilters(sp: Record<string, string | string[] | undefined>): CategoryFilters {
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const direction = one("direction");
  const status = one("status");
  return {
    q: one("q").trim().slice(0, 80),
    direction: direction === "IN" || direction === "OUT" ? direction : "",
    status: status === "DRAFT" || status === "APPROVED" || status === "inactive" ? status : "",
  };
}

/** Everything the categories screen needs (category.manage). Accounts listed are the business book's usable accounts. */
export async function categoriesData(ctx: RequestContext, f: CategoryFilters) {
  return withTenantTx({ orgId: ctx.auth.orgId, userId: ctx.auth.userId }, async (tx) => {
    const orgId = ctx.auth.orgId;
    const [categories, heads, accounts, used] = await Promise.all([
      tx.entryCategory.findMany({
        where: {
          organizationId: orgId,
          ...(f.direction ? { direction: f.direction } : {}),
          ...(f.status === "inactive" ? { isActive: false } : f.status ? { status: f.status, isActive: true } : {}),
          ...(f.q ? { OR: [{ name: { contains: f.q, mode: "insensitive" } }, { nameGu: { contains: f.q, mode: "insensitive" } }] } : {}),
        },
        orderBy: [{ direction: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
        include: { account: { select: { code: true, name: true, nameGu: true } }, costHead: { select: { code: true, name: true, nameGu: true } } },
      }),
      tx.costHead.findMany({ where: { organizationId: orgId }, orderBy: [{ sortOrder: "asc" }, { code: "asc" }] }),
      tx.account.findMany({
        where: { organizationId: orgId, status: "ACTIVE", isGroup: false, book: { kind: "BUSINESS" } }, orderBy: { code: "asc" },
        select: { id: true, code: true, name: true, nameGu: true, groupKey: true, accountClass: true },
      }),
      tx.voucher.groupBy({ by: ["categoryId"], where: { organizationId: orgId, categoryId: { not: null }, status: { in: ["POSTED", "REVERSED"] } }, _count: { _all: true } }),
    ]);
    const usedBy = new Map(used.map((u) => [u.categoryId, u._count._all]));
    const all = await tx.entryCategory.findMany({ where: { organizationId: orgId }, select: { direction: true, nameKey: true } });
    const existing = new Set(all.map((c) => `${c.direction}:${c.nameKey}`));
    return {
      canApprove: can(ctx.auth, "category.approve"),
      categories: categories.map((c) => ({
        id: c.id, version: c.version, name: c.name, nameGu: c.nameGu ?? "", direction: c.direction, status: c.status, isActive: c.isActive,
        accountId: c.accountId, account: c.account, costHeadId: c.costHeadId, costHead: c.costHead, requiresSite: c.requiresSite, restricted: c.restricted,
        sortOrder: c.sortOrder, recorded: usedBy.get(c.id) ?? 0,
      })),
      costHeads: heads.map((h) => ({ id: h.id, version: h.version, code: h.code, name: h.name, nameGu: h.nameGu ?? "", kind: h.kind, isActive: h.isActive })),
      accounts,
      starters: STARTER_CATEGORIES.map((s) => ({ key: s.key, name: s.name, nameGu: s.nameGu, direction: s.direction, exists: existing.has(`${s.direction}:${categoryNameKey(s.name)}`) })),
    };
  });
}

export type CategoriesData = Awaited<ReturnType<typeof categoriesData>>;

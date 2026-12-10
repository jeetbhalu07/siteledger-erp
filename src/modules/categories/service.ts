import "server-only";
import type { Tx } from "@/server/db";
import { recordAudit } from "@/server/audit/service";
import { AppError } from "@/server/authz/errors";
import type { Actor } from "@/modules/ledger/service";
import { auditBase } from "@/modules/setup/service";
import { resolveRole } from "@/modules/coa/service";
import { categoryAccountProblem, categoryNameKey, type CategoryDirection, type CategoryInput, type CostHeadInput } from "./schemas";
import { STARTER_CATEGORIES, STARTER_COST_HEADS } from "./starters";

/**
 * Cost heads and entry categories (ADR-0034). A category's account is a financial decision: new and changed mappings
 * are DRAFT and need category.approve; a mapping used by recorded entries never changes (DB trigger as well).
 */

async function loadAccount(tx: Tx, orgId: string, id: string) {
  const a = await tx.account.findFirst({ where: { id, organizationId: orgId }, include: { book: { select: { kind: true } } } });
  if (!a) throw new AppError("VALIDATION", "ledger_account_unusable", { accountId: ["ledger_account_unusable"] });
  return { id: a.id, accountClass: a.accountClass as string, groupKey: a.groupKey, isGroup: a.isGroup, status: a.status as string, bookKind: a.book.kind as string };
}

async function checkMapping(tx: Tx, orgId: string, d: { direction: CategoryDirection; accountId: string; costHeadId: string | null }) {
  const a = await loadAccount(tx, orgId, d.accountId);
  const problem = categoryAccountProblem(d.direction, a, !!d.costHeadId);
  if (problem) throw new AppError("VALIDATION", problem, { [problem === "category_cost_head_expense_only" ? "costHeadId" : "accountId"]: [problem] });
  if (d.costHeadId) {
    const h = await tx.costHead.findFirst({ where: { id: d.costHeadId, organizationId: orgId, isActive: true } });
    if (!h) throw new AppError("VALIDATION", "cost_head_unusable", { costHeadId: ["cost_head_unusable"] });
  }
}

async function usedByRecorded(tx: Tx, orgId: string, id: string) {
  return (await tx.voucher.count({ where: { organizationId: orgId, categoryId: id, status: { in: ["POSTED", "REVERSED"] } } })) > 0;
}

// ───────────── Cost heads ─────────────

export async function saveCostHead(tx: Tx, actor: Actor, d: CostHeadInput) {
  const taken = await tx.costHead.findFirst({ where: { organizationId: actor.orgId, code: d.code, ...(d.id ? { id: { not: d.id } } : {}) } });
  if (taken) throw new AppError("CONFLICT", "cost_head_code_taken", { code: ["cost_head_code_taken"] });
  const data = { code: d.code, name: d.name, nameGu: d.nameGu, kind: d.kind };
  if (!d.id) {
    const last = await tx.costHead.aggregate({ where: { organizationId: actor.orgId }, _max: { sortOrder: true } });
    const row = await tx.costHead.create({ data: { ...data, organizationId: actor.orgId, createdById: actor.userId, sortOrder: (last._max.sortOrder ?? 0) + 1 } });
    await recordAudit(tx, { ...auditBase(actor), action: "cost_head.create", entity: "cost_head", entityId: row.id, after: data });
    return row;
  }
  const before = await tx.costHead.findFirst({ where: { id: d.id, organizationId: actor.orgId } });
  if (!before) throw new AppError("NOT_FOUND");
  if (d.version !== undefined && before.version !== d.version) throw new AppError("CONFLICT", "record_changed");
  const row = await tx.costHead.update({ where: { id: d.id }, data: { ...data, version: { increment: 1 } } });
  await recordAudit(tx, { ...auditBase(actor), action: "cost_head.update", entity: "cost_head", entityId: row.id,
    before: { code: before.code, name: before.name, nameGu: before.nameGu, kind: before.kind }, after: data });
  return row;
}

export async function setCostHeadActive(tx: Tx, actor: Actor, id: string, active: boolean) {
  const h = await tx.costHead.findFirst({ where: { id, organizationId: actor.orgId } });
  if (!h) throw new AppError("NOT_FOUND");
  if (h.isActive === active) return h;
  const row = await tx.costHead.update({ where: { id }, data: { isActive: active, version: { increment: 1 } } });
  await recordAudit(tx, { ...auditBase(actor), action: active ? "cost_head.activate" : "cost_head.deactivate", entity: "cost_head", entityId: id });
  return row;
}

// ───────────── Categories ─────────────

export async function saveCategory(tx: Tx, actor: Actor, d: CategoryInput) {
  const nameKey = categoryNameKey(d.name);
  const clash = await tx.entryCategory.findFirst({ where: { organizationId: actor.orgId, direction: d.direction, nameKey, ...(d.id ? { id: { not: d.id } } : {}) } });
  if (clash) throw new AppError("CONFLICT", "category_name_taken", { name: ["category_name_taken"] });
  await checkMapping(tx, actor.orgId, d);
  const data = { name: d.name, nameGu: d.nameGu, nameKey, direction: d.direction, accountId: d.accountId, costHeadId: d.costHeadId, requiresSite: d.requiresSite, restricted: d.restricted };
  const audited = { name: d.name, nameGu: d.nameGu, direction: d.direction, accountId: d.accountId, costHeadId: d.costHeadId, requiresSite: d.requiresSite, restricted: d.restricted };

  if (!d.id) {
    const last = await tx.entryCategory.aggregate({ where: { organizationId: actor.orgId, direction: d.direction }, _max: { sortOrder: true } });
    const row = await tx.entryCategory.create({ data: { ...data, organizationId: actor.orgId, createdById: actor.userId, sortOrder: (last._max.sortOrder ?? 0) + 1, status: "DRAFT" } });
    await recordAudit(tx, { ...auditBase(actor), action: "category.create", entity: "entry_category", entityId: row.id, after: { ...audited, status: "DRAFT" } });
    return row;
  }

  const before = await tx.entryCategory.findFirst({ where: { id: d.id, organizationId: actor.orgId } });
  if (!before) throw new AppError("NOT_FOUND");
  if (d.version !== undefined && before.version !== d.version) throw new AppError("CONFLICT", "record_changed");
  const mappingChanged = before.accountId !== d.accountId || before.costHeadId !== d.costHeadId || before.direction !== d.direction;
  if (mappingChanged && (await usedByRecorded(tx, actor.orgId, before.id))) {
    // History must stay explainable: a different mapping means a new category.
    throw new AppError("CONFLICT", "category_mapping_locked", { accountId: ["category_mapping_locked"] });
  }
  const resetApproval = mappingChanged && before.status === "APPROVED";
  const row = await tx.entryCategory.update({
    where: { id: before.id },
    data: { ...data, version: { increment: 1 }, ...(resetApproval ? { status: "DRAFT", approvedById: null, approvedAt: null } : {}) },
  });
  await recordAudit(tx, {
    ...auditBase(actor), action: "category.update", entity: "entry_category", entityId: row.id,
    before: { name: before.name, nameGu: before.nameGu, direction: before.direction, accountId: before.accountId, costHeadId: before.costHeadId, requiresSite: before.requiresSite, restricted: before.restricted, status: before.status },
    after: { ...audited, status: row.status },
  });
  return row;
}

/** Approving a mapping is a financial decision (category.approve). The account is checked again at this moment. */
export async function approveCategory(tx: Tx, actor: Actor, id: string) {
  const c = await tx.entryCategory.findFirst({ where: { id, organizationId: actor.orgId } });
  if (!c) throw new AppError("NOT_FOUND");
  if (c.status === "APPROVED") return c;
  await checkMapping(tx, actor.orgId, { direction: c.direction, accountId: c.accountId, costHeadId: c.costHeadId });
  const row = await tx.entryCategory.update({ where: { id }, data: { status: "APPROVED", approvedById: actor.userId, approvedAt: new Date(), version: { increment: 1 } } });
  await recordAudit(tx, { ...auditBase(actor), action: "category.approve", entity: "entry_category", entityId: id, after: { accountId: c.accountId, costHeadId: c.costHeadId, direction: c.direction } });
  return row;
}

export async function setCategoryActive(tx: Tx, actor: Actor, id: string, active: boolean) {
  const c = await tx.entryCategory.findFirst({ where: { id, organizationId: actor.orgId } });
  if (!c) throw new AppError("NOT_FOUND");
  if (c.isActive === active) return c;
  const row = await tx.entryCategory.update({ where: { id }, data: { isActive: active, version: { increment: 1 } } });
  await recordAudit(tx, { ...auditBase(actor), action: active ? "category.activate" : "category.deactivate", entity: "entry_category", entityId: id });
  return row;
}

/** Moves a category one place up or down within its direction (the order of the quick-entry buttons). */
export async function moveCategory(tx: Tx, actor: Actor, id: string, to: "up" | "down") {
  const c = await tx.entryCategory.findFirst({ where: { id, organizationId: actor.orgId } });
  if (!c) throw new AppError("NOT_FOUND");
  const list = await tx.entryCategory.findMany({ where: { organizationId: actor.orgId, direction: c.direction }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true } });
  const i = list.findIndex((x) => x.id === id);
  const j = to === "up" ? i - 1 : i + 1;
  if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j]!, list[i]!];
  // Renumber the whole direction so the order is always a clean 1..n.
  for (const [n, x] of list.entries()) await tx.entryCategory.update({ where: { id: x.id }, data: { sortOrder: n + 1 } });
  await recordAudit(tx, { ...auditBase(actor), action: "category.reorder", entity: "entry_category", entityId: id, after: { to } });
}

/**
 * Creates the chosen starter categories as DRAFTS (and the cost heads they need). Each one's account comes from the
 * chart's role map; a role the chart does not have is skipped and reported, never guessed.
 */
export async function addStarterCategories(tx: Tx, actor: Actor, keys: string[]) {
  const wanted = STARTER_CATEGORIES.filter((s) => keys.includes(s.key));
  if (!wanted.length) throw new AppError("VALIDATION", "category_starter_pick");
  const created: string[] = [];
  const skipped: { key: string; reason: string }[] = [];
  const heads = new Map<string, string>();
  for (const code of new Set(wanted.map((w) => w.costHead).filter((c): c is string => !!c))) {
    const existing = await tx.costHead.findFirst({ where: { organizationId: actor.orgId, code } });
    if (existing) {
      heads.set(code, existing.id);
      continue;
    }
    const def = STARTER_COST_HEADS.find((h) => h.code === code)!;
    const row = await saveCostHead(tx, actor, { code: def.code, name: def.name, nameGu: def.nameGu, kind: def.kind });
    heads.set(code, row.id);
  }
  for (const s of wanted) {
    if (await tx.entryCategory.findFirst({ where: { organizationId: actor.orgId, direction: s.direction, nameKey: categoryNameKey(s.name) } })) {
      skipped.push({ key: s.key, reason: "category_name_taken" });
      continue;
    }
    let accountId: string;
    try {
      accountId = await resolveRole(tx, actor.orgId, s.role);
    } catch {
      skipped.push({ key: s.key, reason: "coa_role_missing" });
      continue;
    }
    const row = await saveCategory(tx, actor, {
      name: s.name, nameGu: s.nameGu, direction: s.direction, accountId, costHeadId: s.costHead ? heads.get(s.costHead) ?? null : null,
      requiresSite: s.requiresSite, restricted: s.restricted,
    });
    await tx.entryCategory.update({ where: { id: row.id }, data: { sourceRole: s.role } });
    created.push(s.key);
  }
  await recordAudit(tx, { ...auditBase(actor), action: "category.starters", entity: "entry_category", after: { created, skipped } });
  return { created, skipped };
}

/**
 * A category as used by an entry. Drafts may use a DRAFT category; recording needs an APPROVED one (re-checked in
 * postVoucher). Restricted categories are for people with access to all sites.
 */
export async function categoryForEntry(tx: Tx, orgId: string, id: string, opts: { direction: CategoryDirection; allSites: boolean }) {
  const c = await tx.entryCategory.findFirst({ where: { id, organizationId: orgId } });
  if (!c || (c.restricted && !opts.allSites)) throw new AppError("VALIDATION", "category_unusable", { categoryId: ["category_unusable"] });
  if (!c.isActive) throw new AppError("VALIDATION", "category_inactive", { categoryId: ["category_inactive"] });
  if (c.direction !== opts.direction) throw new AppError("VALIDATION", "category_wrong_direction", { categoryId: ["category_wrong_direction"] });
  return c;
}

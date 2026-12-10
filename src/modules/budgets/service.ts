import "server-only";
import type { Tx } from "@/server/db";
import { recordAudit } from "@/server/audit/service";
import { AppError } from "@/server/authz/errors";
import { money, moneyString } from "@/lib/money";
import type { Actor } from "@/modules/ledger/service";
import { auditBase } from "@/modules/setup/service";
import type { BudgetDraftInput } from "./schemas";

/**
 * Site budgets (P2-M4). Revision 1 is the original budget; each change is a new revision with a reason and an
 * effective date. A revision is prepared (DRAFT), sent for approval, and approved or rejected by someone other than
 * the person who prepared it (also a DB CHECK). Decided revisions are frozen (DB trigger). Budgets never post anything.
 */

const day = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
const ymdOf = (d: Date) => d.toISOString().slice(0, 10);

async function loadRevision(tx: Tx, orgId: string, id: string) {
  const r = await tx.siteBudgetRevision.findFirst({ where: { id, organizationId: orgId }, include: { lines: true } });
  if (!r) throw new AppError("NOT_FOUND");
  return r;
}

async function checkLines(tx: Tx, orgId: string, lines: BudgetDraftInput["lines"]) {
  const ids = lines.map((l) => l.costHeadId);
  if (new Set(ids).size !== ids.length) throw new AppError("VALIDATION", "budget_cost_head_twice");
  const heads = await tx.costHead.count({ where: { organizationId: orgId, id: { in: ids }, isActive: true } });
  if (heads !== ids.length) throw new AppError("VALIDATION", "cost_head_unusable");
  return moneyString(lines.reduce((t, l) => t.plus(money(l.amount)), money("0")));
}

export async function latestApproved(tx: Tx, orgId: string, siteId: string, asOf?: string) {
  return tx.siteBudgetRevision.findFirst({
    where: { organizationId: orgId, siteId, status: "APPROVED", ...(asOf ? { effectiveFrom: { lte: day(asOf) } } : {}) },
    orderBy: [{ effectiveFrom: "desc" }, { revisionNo: "desc" }],
    include: { lines: true },
  });
}

/** Creates a new draft revision, or changes the open draft. Only one revision per site is open at a time. */
export async function saveBudgetDraft(tx: Tx, actor: Actor, d: BudgetDraftInput) {
  const site = await tx.site.findFirst({ where: { id: d.siteId, organizationId: actor.orgId }, select: { id: true } });
  if (!site) throw new AppError("NOT_FOUND");
  const total = await checkLines(tx, actor.orgId, d.lines);
  const approved = await latestApproved(tx, actor.orgId, d.siteId);
  if (approved && day(d.effectiveFrom) < approved.effectiveFrom) {
    throw new AppError("VALIDATION", "budget_effective_order", { effectiveFrom: ["budget_effective_order"] });
  }
  const lineRows = (revisionId: string) => d.lines.map((l) => ({ organizationId: actor.orgId, revisionId, costHeadId: l.costHeadId, amount: moneyString(l.amount), note: l.note }));

  if (d.revisionId) {
    const r = await loadRevision(tx, actor.orgId, d.revisionId);
    if (r.siteId !== d.siteId) throw new AppError("NOT_FOUND");
    if (r.status !== "DRAFT") throw new AppError("CONFLICT", "budget_not_draft");
    if (d.version !== undefined && r.version !== d.version) throw new AppError("CONFLICT", "record_changed");
    if (r.revisionNo > 1 && !d.reason) throw new AppError("VALIDATION", "budget_reason_required", { reason: ["budget_reason_required"] });
    await tx.siteBudgetLine.deleteMany({ where: { organizationId: actor.orgId, revisionId: r.id } });
    await tx.siteBudgetLine.createMany({ data: lineRows(r.id) });
    const row = await tx.siteBudgetRevision.update({ where: { id: r.id }, data: { effectiveFrom: day(d.effectiveFrom), reason: d.reason, totalAmount: total, version: { increment: 1 } } });
    await recordAudit(tx, { ...auditBase(actor), action: "budget.update", entity: "site_budget_revision", entityId: r.id,
      before: { total: moneyString(r.totalAmount), effectiveFrom: ymdOf(r.effectiveFrom), lines: r.lines.map((l) => ({ costHeadId: l.costHeadId, amount: moneyString(l.amount) })) },
      after: { total, effectiveFrom: d.effectiveFrom, lines: d.lines.map((l) => ({ costHeadId: l.costHeadId, amount: moneyString(l.amount) })) } });
    return row;
  }

  const open = await tx.siteBudgetRevision.findFirst({ where: { organizationId: actor.orgId, siteId: d.siteId, status: { in: ["DRAFT", "PENDING_APPROVAL"] } } });
  if (open) throw new AppError("CONFLICT", "budget_open_revision_exists");
  // Revision numbers are per site; the advisory lock keeps two people from taking the same number.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`budget:${actor.orgId}:${d.siteId}`}, 0))`;
  const last = await tx.siteBudgetRevision.aggregate({ where: { organizationId: actor.orgId, siteId: d.siteId }, _max: { revisionNo: true } });
  const revisionNo = (last._max.revisionNo ?? 0) + 1;
  if (revisionNo > 1 && !d.reason) throw new AppError("VALIDATION", "budget_reason_required", { reason: ["budget_reason_required"] });
  const row = await tx.siteBudgetRevision.create({
    data: { organizationId: actor.orgId, siteId: d.siteId, revisionNo, effectiveFrom: day(d.effectiveFrom), reason: d.reason, totalAmount: total, createdById: actor.userId },
  });
  await tx.siteBudgetLine.createMany({ data: lineRows(row.id) });
  await recordAudit(tx, { ...auditBase(actor), action: "budget.create", entity: "site_budget_revision", entityId: row.id,
    after: { siteId: d.siteId, revisionNo, total, effectiveFrom: d.effectiveFrom, lines: d.lines.map((l) => ({ costHeadId: l.costHeadId, amount: moneyString(l.amount) })) } });
  return row;
}

export async function submitBudget(tx: Tx, actor: Actor, id: string) {
  const r = await loadRevision(tx, actor.orgId, id);
  if (r.status !== "DRAFT") throw new AppError("CONFLICT", "budget_not_draft");
  if (!r.lines.length) throw new AppError("VALIDATION", "budget_lines_required");
  const row = await tx.siteBudgetRevision.update({ where: { id }, data: { status: "PENDING_APPROVAL", submittedById: actor.userId, submittedAt: new Date(), version: { increment: 1 } } });
  await recordAudit(tx, { ...auditBase(actor), action: "budget.submit", entity: "site_budget_revision", entityId: id });
  return row;
}

/** The person who sent a revision can take it back to change it, before anyone decides. */
export async function withdrawBudget(tx: Tx, actor: Actor, id: string) {
  const r = await loadRevision(tx, actor.orgId, id);
  if (r.status !== "PENDING_APPROVAL") throw new AppError("CONFLICT", "budget_not_pending");
  const row = await tx.siteBudgetRevision.update({ where: { id }, data: { status: "DRAFT", submittedById: null, submittedAt: null, version: { increment: 1 } } });
  await recordAudit(tx, { ...auditBase(actor), action: "budget.withdraw", entity: "site_budget_revision", entityId: id });
  return row;
}

export async function decideBudget(tx: Tx, actor: Actor, input: { id: string; approve: boolean; note: string | null }) {
  const r = await loadRevision(tx, actor.orgId, input.id);
  if (r.status !== "PENDING_APPROVAL") throw new AppError("CONFLICT", "budget_not_pending");
  // Segregation of duties: whoever prepared the revision does not decide it.
  if (r.createdById === actor.userId) throw new AppError("FORBIDDEN", "budget_self_approval");
  if (!input.approve && !input.note) throw new AppError("VALIDATION", "budget_reject_reason", { note: ["budget_reject_reason"] });
  const row = await tx.siteBudgetRevision.update({
    where: { id: r.id },
    data: { status: input.approve ? "APPROVED" : "REJECTED", decidedById: actor.userId, decidedAt: new Date(), decisionNote: input.note, version: { increment: 1 } },
  });
  await recordAudit(tx, { ...auditBase(actor), action: input.approve ? "budget.approve" : "budget.reject", entity: "site_budget_revision", entityId: r.id,
    after: { revisionNo: r.revisionNo, total: moneyString(r.totalAmount), note: input.note } });
  return row;
}

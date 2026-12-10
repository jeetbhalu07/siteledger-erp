import "server-only";
import { createHash } from "node:crypto";
import type { Tx } from "@/server/db";
import { AppError } from "@/server/authz/errors";
import { recordAudit } from "@/server/audit/service";
import { moneyString } from "@/lib/money";
import { getPolicy } from "@/modules/setup/service";
import type { Actor } from "@/modules/ledger/service";
import type { ApprovalRuleInput } from "./schemas";

/**
 * Approval routing (P2-M7). An entry needs approval when the organization policy `approval.vouchers` says every entry
 * does, or when an active rule matches it. No rule exists until the owner creates one (doc 15 #12): nothing is seeded.
 * Approval is a separate step from recording: it never writes to the ledger.
 */

const auditBase = (a: Actor) => ({ orgId: a.orgId, actorUserId: a.userId, ip: a.ip, userAgent: a.userAgent, requestId: a.requestId });

export type RuleView = { id: string; name: string; requireDocument: boolean };
export type ApprovalNeeds = { required: boolean; byPolicy: boolean; requireDocument: boolean; rules: RuleView[] };

import { ruleMatches, type VoucherFacts } from "./match";

export { ruleMatches };

export async function activeRules(tx: Tx, orgId: string) {
  return tx.approvalRule.findMany({ where: { organizationId: orgId, isActive: true }, orderBy: { createdAt: "asc" } });
}

export async function approvalNeedsFor(tx: Tx, orgId: string, v: VoucherFacts): Promise<ApprovalNeeds> {
  const byPolicy = (await getPolicy(tx, orgId, "approval.vouchers"))?.required === true;
  // Opening balances are approved through the import review (gate G6), not by entry rules.
  const rules = v.intent === "OPENING_BALANCE" ? [] : (await activeRules(tx, orgId)).filter((r) => ruleMatches(r, v));
  return {
    required: byPolicy || rules.length > 0, byPolicy,
    requireDocument: rules.some((r) => r.requireDocument),
    rules: rules.map((r) => ({ id: r.id, name: r.name, requireDocument: r.requireDocument })),
  };
}

export type ApprovalHints = { byPolicy: boolean; rules: { intent: string | null; minAmount: string | null; categoryId: string | null; siteId: string | null; requireDocument: boolean }[] };

/** Active rule conditions for entry screens, so the main button can say "Send for approval". The server decides. */
export async function approvalHints(tx: Tx, orgId: string): Promise<ApprovalHints> {
  const byPolicy = (await getPolicy(tx, orgId, "approval.vouchers"))?.required === true;
  const rules = await activeRules(tx, orgId);
  return {
    byPolicy,
    rules: rules.map((r) => ({ intent: r.intent, minAmount: r.minAmount ? moneyString(r.minAmount) : null, categoryId: r.categoryId, siteId: r.siteId, requireDocument: r.requireDocument })),
  };
}

/**
 * The money details an approval covers. Recording compares the stored fingerprint with the entry as it is then, so an
 * approval never covers different figures (the DB also freezes these fields while an entry waits or is approved).
 */
export function approvalFingerprint(v: Omit<VoucherFacts, "lines"> & {
  voucherDate: Date; bookId: string; partyId: string | null; paymentMode: string | null; counterparty: string | null;
  lines: { accountId: string; debit: { toString(): string }; credit: { toString(): string }; siteId: string | null }[];
}): string {
  const facts = {
    intent: v.intent, date: v.voucherDate.toISOString().slice(0, 10), total: moneyString(v.totalAmount), book: v.bookId,
    category: v.categoryId, site: v.siteId, party: v.partyId, mode: v.paymentMode, counterparty: v.counterparty,
    lines: v.lines.map((l) => [l.accountId, moneyString(l.debit), moneyString(l.credit), l.siteId]),
  };
  return createHash("sha256").update(JSON.stringify(facts)).digest("hex");
}

// ───────────── Rule management ─────────────

async function checkRefs(tx: Tx, orgId: string, input: ApprovalRuleInput) {
  if (input.categoryId && !(await tx.entryCategory.count({ where: { id: input.categoryId, organizationId: orgId } }))) {
    throw new AppError("VALIDATION", undefined, { categoryId: ["errors.required"] });
  }
  if (input.siteId && !(await tx.site.count({ where: { id: input.siteId, organizationId: orgId } }))) {
    throw new AppError("VALIDATION", undefined, { siteId: ["errors.required"] });
  }
}

const ruleData = (input: ApprovalRuleInput) => ({
  name: input.name, intent: input.intent, minAmount: input.minAmount, categoryId: input.categoryId, siteId: input.siteId, requireDocument: input.requireDocument,
});
const ruleAudit = (input: ApprovalRuleInput) => ({ ...ruleData(input) });

export async function saveApprovalRule(tx: Tx, actor: Actor, input: ApprovalRuleInput) {
  await checkRefs(tx, actor.orgId, input);
  if (!input.id) {
    const r = await tx.approvalRule.create({ data: { organizationId: actor.orgId, createdById: actor.userId, ...ruleData(input) } });
    await recordAudit(tx, { ...auditBase(actor), action: "approval_rule.create", entity: "approval_rule", entityId: r.id, after: ruleAudit(input) });
    return r;
  }
  const old = await tx.approvalRule.findFirst({ where: { id: input.id, organizationId: actor.orgId } });
  if (!old) throw new AppError("NOT_FOUND");
  if (input.version !== old.version) throw new AppError("CONFLICT");
  const r = await tx.approvalRule.update({ where: { id: old.id }, data: { ...ruleData(input), version: { increment: 1 } } });
  await recordAudit(tx, {
    ...auditBase(actor), action: "approval_rule.update", entity: "approval_rule", entityId: r.id,
    before: { name: old.name, intent: old.intent, minAmount: old.minAmount ? moneyString(old.minAmount) : null, categoryId: old.categoryId, siteId: old.siteId, requireDocument: old.requireDocument },
    after: ruleAudit(input),
  });
  return r;
}

export async function setApprovalRuleActive(tx: Tx, actor: Actor, input: { id: string; version: number; active: boolean }) {
  const old = await tx.approvalRule.findFirst({ where: { id: input.id, organizationId: actor.orgId } });
  if (!old) throw new AppError("NOT_FOUND");
  if (input.version !== old.version) throw new AppError("CONFLICT");
  await tx.approvalRule.update({ where: { id: old.id }, data: { isActive: input.active, version: { increment: 1 } } });
  await recordAudit(tx, { ...auditBase(actor), action: input.active ? "approval_rule.activate" : "approval_rule.deactivate", entity: "approval_rule", entityId: old.id });
}

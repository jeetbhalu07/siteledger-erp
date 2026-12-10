import "server-only";
import { z } from "zod";
import type { Tx } from "@/server/db";
import { recordAudit } from "@/server/audit/service";
import { AppError } from "@/server/authz/errors";
import { moneyString } from "@/lib/money";
import { ensureBusinessBook, postEntry, reverseEntry, toYmd, type Actor } from "@/modules/ledger/service";
import { checkLines } from "@/modules/ledger/validation";
import { isMoneyGroup, isOwnerFundingGroup } from "@/modules/coa/groups";
import { ownerRole, resolveRole } from "@/modules/coa/service";
import { assertAccountingActive, auditBase, getPolicy, getProfile, getSetupStatus } from "@/modules/setup/service";
import { INTENTS, intentPayloads, isIntentKey, type IntentKey } from "./intents";

type Line = { accountId: string; debit: string; credit: string; siteId: string | null; narration: string | null };
type Built = { lines: Line[]; header: { voucherDate: string; narration: string | null; counterparty: string | null; referenceNo: string | null } };

async function account(tx: Tx, orgId: string, id: string) {
  const a = await tx.account.findFirst({ where: { id, organizationId: orgId, status: "ACTIVE", isGroup: false, book: { kind: "BUSINESS" } } });
  if (!a) throw new AppError("VALIDATION", "ledger_account_unusable");
  return a;
}

async function ownerAccount(tx: Tx, orgId: string, ownerId: string, kind: "CAPITAL" | "CURRENT" | "DRAWINGS") {
  const owner = await tx.businessOwner.findFirst({ where: { id: ownerId, organizationId: orgId, isActive: true } });
  if (!owner) throw new AppError("VALIDATION", "voucher_owner_unknown");
  if (owner.recordStatus !== "CONFIRMED") throw new AppError("CONFLICT", "voucher_owner_unconfirmed");
  return resolveRole(tx, orgId, ownerRole(kind, owner.id));
}

/** Turns an intent payload into balanced lines. Validates which accounts each intent may use. */
export async function buildIntent(tx: Tx, orgId: string, intent: IntentKey, raw: unknown): Promise<Built> {
  const parsed = intentPayloads[intent].safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const i of parsed.error.issues) (fieldErrors[i.path.join(".") || "_"] ??= []).push(i.message);
    throw new AppError("VALIDATION", "VALIDATION", fieldErrors);
  }
  const p = parsed.data as Record<string, unknown> & { voucherDate: string };
  const header = { voucherDate: p.voucherDate, narration: (p.narration as string | null) ?? null, counterparty: (p.counterparty as string | null) ?? null, referenceNo: (p.referenceNo as string | null) ?? null };
  const amt = typeof p.amount === "string" ? moneyString(p.amount) : "0.00";
  const site = (p.siteId as string | null | undefined) ?? null;
  const L = (accountId: string, side: "dr" | "cr", siteId: string | null = null): Line =>
    ({ accountId, debit: side === "dr" ? amt : "0.00", credit: side === "cr" ? amt : "0.00", siteId, narration: null });

  switch (intent) {
    case "MONEY_IN":
    case "MONEY_OUT": {
      const m = await account(tx, orgId, p.moneyAccountId as string);
      const o = await account(tx, orgId, p.otherAccountId as string);
      if (!isMoneyGroup(m.groupKey)) throw new AppError("VALIDATION", "voucher_money_account_required", { moneyAccountId: ["voucher_money_account_required"] });
      if (isMoneyGroup(o.groupKey)) throw new AppError("VALIDATION", "voucher_use_transfer", { otherAccountId: ["voucher_use_transfer"] });
      if (isOwnerFundingGroup(o.groupKey)) throw new AppError("VALIDATION", "voucher_use_owner_entry", { otherAccountId: ["voucher_use_owner_entry"] });
      const siteForOther = o.accountClass === "INCOME" || o.accountClass === "EXPENSE" ? site : null;
      return { header, lines: intent === "MONEY_IN" ? [L(m.id, "dr"), L(o.id, "cr", siteForOther)] : [L(o.id, "dr", siteForOther), L(m.id, "cr")] };
    }
    case "TRANSFER": {
      const from = await account(tx, orgId, p.fromAccountId as string);
      const to = await account(tx, orgId, p.toAccountId as string);
      if (!isMoneyGroup(from.groupKey) || !isMoneyGroup(to.groupKey)) throw new AppError("VALIDATION", "voucher_money_account_required");
      if (from.id === to.id) throw new AppError("VALIDATION", "voucher_same_account", { toAccountId: ["voucher_same_account"] });
      return { header, lines: [L(to.id, "dr"), L(from.id, "cr")] };
    }
    case "OWNER_CAPITAL_IN":
    case "OWNER_DRAWINGS": {
      const m = await account(tx, orgId, p.moneyAccountId as string);
      if (!isMoneyGroup(m.groupKey)) throw new AppError("VALIDATION", "voucher_money_account_required");
      const ownerAcc = await ownerAccount(tx, orgId, p.ownerId as string, intent === "OWNER_CAPITAL_IN" ? "CAPITAL" : "DRAWINGS");
      return { header, lines: intent === "OWNER_CAPITAL_IN" ? [L(m.id, "dr"), L(ownerAcc, "cr")] : [L(ownerAcc, "dr"), L(m.id, "cr")] };
    }
    case "OWNER_PAID_EXPENSE": {
      const exp = await account(tx, orgId, p.expenseAccountId as string);
      if (exp.accountClass !== "EXPENSE" && exp.accountClass !== "ASSET") throw new AppError("VALIDATION", "voucher_expense_or_asset");
      if (isMoneyGroup(exp.groupKey)) throw new AppError("VALIDATION", "voucher_expense_or_asset");
      const treatment = await getPolicy(tx, orgId, "owner.paidExpenseTreatment", p.voucherDate);
      if (!treatment) throw new AppError("CONFLICT", "voucher_gate_closed");
      const profile = await getProfile(tx, orgId);
      if (treatment === "CAPITAL" && profile?.legalStructure === "PRIVATE_LIMITED") throw new AppError("CONFLICT", "voucher_not_for_structure");
      const credit = await ownerAccount(tx, orgId, p.ownerId as string, treatment === "PAYABLE" ? "CURRENT" : "CAPITAL");
      return { header, lines: [L(exp.id, "dr", exp.accountClass === "EXPENSE" ? site : null), L(credit, "cr")] };
    }
    case "OWNER_REIMBURSE": {
      const m = await account(tx, orgId, p.moneyAccountId as string);
      if (!isMoneyGroup(m.groupKey)) throw new AppError("VALIDATION", "voucher_money_account_required");
      const treatment = await getPolicy(tx, orgId, "owner.paidExpenseTreatment", p.voucherDate);
      if (treatment !== "PAYABLE") throw new AppError("CONFLICT", "voucher_gate_closed");
      const current = await ownerAccount(tx, orgId, p.ownerId as string, "CURRENT");
      return { header, lines: [L(current, "dr"), L(m.id, "cr")] };
    }
    case "MANUAL_JOURNAL": {
      const lines = (p.lines as { accountId: string; debit: string; credit: string; siteId?: string | null; narration?: string | null }[]).map((l) => ({
        accountId: l.accountId, debit: moneyString(l.debit), credit: moneyString(l.credit), siteId: l.siteId ?? null, narration: l.narration ?? null,
      }));
      for (const l of lines) await account(tx, orgId, l.accountId);
      return { header, lines };
    }
  }
}

/** Whether an intent can be used now (gates + legal structure). Drafts may be saved earlier; posting re-checks. */
export async function intentAvailability(tx: Tx, orgId: string): Promise<Record<IntentKey, { enabled: boolean; reason: string | null }>> {
  const status = await getSetupStatus(tx, orgId);
  const out = {} as Record<IntentKey, { enabled: boolean; reason: string | null }>;
  for (const [k, def] of Object.entries(INTENTS) as [IntentKey, (typeof INTENTS)[IntentKey]][]) {
    if (def.notFor && status.legalStructure && def.notFor.includes(status.legalStructure)) out[k] = { enabled: false, reason: "voucher_not_for_structure" };
    else if (def.gates.some((g) => !status.gates[g])) out[k] = { enabled: false, reason: "voucher_gate_closed" };
    else out[k] = { enabled: true, reason: null };
  }
  return out;
}

function totalOf(lines: Line[]) {
  const c = checkLines(lines);
  if (!c.ok) throw new AppError("VALIDATION", c.code);
  return moneyString(c.total);
}

async function load(tx: Tx, orgId: string, id: string) {
  const v = await tx.voucher.findFirst({ where: { id, organizationId: orgId }, include: { lines: { orderBy: { lineNo: "asc" } } } });
  if (!v) throw new AppError("NOT_FOUND");
  return v;
}

export const draftInput = z.object({ intent: z.string(), payload: z.unknown() });

export async function createDraft(tx: Tx, actor: Actor, input: { intent: string; payload: unknown; clientKey?: string | null }) {
  if (!isIntentKey(input.intent)) throw new AppError("VALIDATION", "voucher_intent_unknown");
  if (input.clientKey) {
    // A repeated submit of the same form (double tap, network retry) returns the entry already created.
    const existing = await tx.voucher.findFirst({ where: { organizationId: actor.orgId, clientKey: input.clientKey } });
    if (existing) {
      if (existing.intent !== input.intent) throw new AppError("CONFLICT");
      return existing;
    }
  }
  const built = await buildIntent(tx, actor.orgId, input.intent, input.payload);
  const total = totalOf(built.lines);
  const book = await ensureBusinessBook(tx, actor.orgId);
  const v = await tx.voucher.create({
    data: {
      organizationId: actor.orgId, bookId: book.id, voucherType: INTENTS[input.intent].voucherType, intent: input.intent,
      voucherDate: new Date(`${built.header.voucherDate}T00:00:00.000Z`), narration: built.header.narration, counterparty: built.header.counterparty,
      referenceNo: built.header.referenceNo, totalAmount: total, createdById: actor.userId, clientKey: input.clientKey ?? null,
      lines: { create: built.lines.map((l, i) => ({ lineNo: i + 1, ...l })) },
    },
  });
  await recordAudit(tx, { ...auditBase(actor), action: "voucher.create", entity: "voucher", entityId: v.id, after: { intent: input.intent, total, voucherDate: built.header.voucherDate } });
  return v;
}

export async function updateDraft(tx: Tx, actor: Actor, input: { id: string; version: number; payload: unknown }) {
  const v = await load(tx, actor.orgId, input.id);
  if (v.status !== "DRAFT") throw new AppError("CONFLICT", "voucher_not_draft");
  if (v.version !== input.version) throw new AppError("CONFLICT");
  if (!isIntentKey(v.intent)) throw new AppError("VALIDATION", "voucher_intent_unknown");
  const built = await buildIntent(tx, actor.orgId, v.intent, input.payload);
  const total = totalOf(built.lines);
  await tx.voucherLine.deleteMany({ where: { voucherId: v.id } });
  const updated = await tx.voucher.update({
    where: { id: v.id },
    data: {
      voucherDate: new Date(`${built.header.voucherDate}T00:00:00.000Z`), narration: built.header.narration, counterparty: built.header.counterparty,
      referenceNo: built.header.referenceNo, totalAmount: total, version: { increment: 1 },
      lines: { create: built.lines.map((l, i) => ({ lineNo: i + 1, ...l })) },
    },
  });
  await recordAudit(tx, { ...auditBase(actor), action: "voucher.update", entity: "voucher", entityId: v.id, before: { total: moneyString(v.totalAmount) }, after: { total } });
  return updated;
}

export async function approvalRequired(tx: Tx, orgId: string) {
  return (await getPolicy(tx, orgId, "approval.vouchers"))?.required === true;
}

export async function submitVoucher(tx: Tx, actor: Actor, id: string) {
  const v = await load(tx, actor.orgId, id);
  if (v.status !== "DRAFT") throw new AppError("CONFLICT", "voucher_not_draft");
  if (!(await approvalRequired(tx, actor.orgId))) throw new AppError("CONFLICT", "voucher_approval_not_required");
  await tx.voucher.update({ where: { id }, data: { status: "PENDING_APPROVAL", submittedById: actor.userId, submittedAt: new Date(), version: { increment: 1 } } });
  await recordAudit(tx, { ...auditBase(actor), action: "voucher.submit", entity: "voucher", entityId: id });
}

export async function approveVoucher(tx: Tx, actor: Actor, id: string) {
  const v = await load(tx, actor.orgId, id);
  if (v.status !== "PENDING_APPROVAL") throw new AppError("CONFLICT", "voucher_not_pending");
  // Segregation of duties: the person who prepared an entry does not approve it.
  if (v.createdById === actor.userId) throw new AppError("FORBIDDEN", "voucher_self_approval");
  await tx.voucher.update({ where: { id }, data: { status: "APPROVED", approvedById: actor.userId, approvedAt: new Date(), version: { increment: 1 } } });
  await recordAudit(tx, { ...auditBase(actor), action: "voucher.approve", entity: "voucher", entityId: id });
}

export async function returnToDraft(tx: Tx, actor: Actor, id: string, reason: string) {
  const v = await load(tx, actor.orgId, id);
  if (v.status !== "PENDING_APPROVAL" && v.status !== "APPROVED") throw new AppError("CONFLICT", "voucher_not_pending");
  await tx.voucher.update({ where: { id }, data: { status: "DRAFT", approvedById: null, approvedAt: null, version: { increment: 1 } } });
  await recordAudit(tx, { ...auditBase(actor), action: "voucher.return", entity: "voucher", entityId: id, after: { reason } });
}

export async function cancelVoucher(tx: Tx, actor: Actor, id: string, reason: string) {
  const v = await load(tx, actor.orgId, id);
  if (!["DRAFT", "PENDING_APPROVAL", "APPROVED"].includes(v.status)) throw new AppError("CONFLICT", "voucher_use_reverse");
  await tx.voucher.update({ where: { id }, data: { status: "CANCELLED", closedById: actor.userId, closedAt: new Date(), closeReason: reason, version: { increment: 1 } } });
  await recordAudit(tx, { ...auditBase(actor), action: "voucher.cancel", entity: "voucher", entityId: id, after: { reason } });
}

/** Posts a voucher through the ledger engine. Gates and approval are re-checked here, at the last moment. */
export async function postVoucher(tx: Tx, actor: Actor, id: string, opts: { opening?: boolean } = {}) {
  await tx.$queryRaw`SELECT id FROM voucher WHERE organization_id = ${actor.orgId}::uuid AND id = ${id}::uuid FOR UPDATE`;
  const v = await load(tx, actor.orgId, id);
  if (v.status === "POSTED") return v; // idempotent
  await assertAccountingActive(tx, actor.orgId);
  if (isIntentKey(v.intent)) {
    const avail = (await intentAvailability(tx, actor.orgId))[v.intent];
    if (!avail.enabled) throw new AppError("CONFLICT", avail.reason ?? "voucher_gate_closed");
  } else if (!(v.intent === "OPENING_BALANCE" && opts.opening)) {
    // Opening balances are posted only by the import commit (gate G6), never as a free-form voucher.
    throw new AppError("VALIDATION", "voucher_intent_unknown");
  }
  const needsApproval = await approvalRequired(tx, actor.orgId);
  if (needsApproval && v.status !== "APPROVED") throw new AppError("CONFLICT", "voucher_needs_approval");
  if (!needsApproval && !["DRAFT", "APPROVED"].includes(v.status)) throw new AppError("CONFLICT", "voucher_not_draft");
  const def = isIntentKey(v.intent) ? INTENTS[v.intent] : { voucherType: "OPENING" as const, affectsPnl: true };
  const posted = await postEntry(tx, actor, {
    entryDate: toYmd(v.voucherDate), voucherType: def.voucherType, intent: v.intent, affectsPnl: def.affectsPnl,
    narration: v.narration, source: { type: "voucher", id: v.id }, idempotencyKey: `voucher:${v.id}`,
    approvedById: v.approvedById, templateVersion: "intent/v1",
    lines: v.lines.map((l) => ({ accountId: l.accountId, debit: moneyString(l.debit), credit: moneyString(l.credit), siteId: l.siteId, narration: l.narration })),
  }, { bookId: v.bookId });
  const updated = await tx.voucher.update({
    where: { id }, data: { status: "POSTED", journalEntryId: posted.id, postedById: actor.userId, postedAt: new Date(), version: { increment: 1 } },
  });
  await recordAudit(tx, { ...auditBase(actor), action: "voucher.post", entity: "voucher", entityId: id, after: { voucherNumber: posted.voucherNumber, journalEntryId: posted.id } });
  return updated;
}

export async function reverseVoucher(tx: Tx, actor: Actor, input: { id: string; reason: string; reversalDate: string }) {
  const v = await load(tx, actor.orgId, input.id);
  if (v.status !== "POSTED" || !v.journalEntryId) throw new AppError("CONFLICT", "ledger_already_reversed");
  const rev = await reverseEntry(tx, actor, { entryId: v.journalEntryId, reversalDate: input.reversalDate, reason: input.reason, idempotencyKey: `voucher-reverse:${v.id}` });
  await tx.voucher.update({ where: { id: v.id }, data: { status: "REVERSED", reversalEntryId: rev.id, closedById: actor.userId, closedAt: new Date(), closeReason: input.reason, version: { increment: 1 } } });
  await recordAudit(tx, { ...auditBase(actor), action: "voucher.reverse", entity: "voucher", entityId: v.id, after: { reversalNumber: rev.voucherNumber, reason: input.reason } });
  return rev;
}

export async function deleteDraft(tx: Tx, actor: Actor, id: string) {
  const v = await load(tx, actor.orgId, id);
  if (v.status !== "DRAFT") throw new AppError("CONFLICT", "voucher_not_draft");
  await tx.voucher.delete({ where: { id } });
  await recordAudit(tx, { ...auditBase(actor), action: "voucher.delete_draft", entity: "voucher", entityId: id, before: { intent: v.intent, total: moneyString(v.totalAmount) } });
}

/** Loads a voucher's draft payload back into the intent's form shape (for editing a draft). */
export function payloadFromVoucher(v: { intent: string; voucherDate: Date; narration: string | null; counterparty: string | null; referenceNo: string | null; totalAmount: { toString(): string }; lines: { accountId: string; debit: { toString(): string }; credit: { toString(): string }; siteId: string | null; narration: string | null }[] }) {
  const base = { voucherDate: toYmd(v.voucherDate), narration: v.narration ?? "", counterparty: v.counterparty ?? "", referenceNo: v.referenceNo ?? "", amount: moneyString(v.totalAmount) };
  const debitLine = v.lines.find((l) => moneyString(l.debit) !== "0.00");
  const creditLine = v.lines.find((l) => moneyString(l.credit) !== "0.00");
  switch (v.intent) {
    case "MONEY_IN": return { ...base, moneyAccountId: debitLine?.accountId ?? "", otherAccountId: creditLine?.accountId ?? "", siteId: creditLine?.siteId ?? null };
    case "MONEY_OUT": return { ...base, moneyAccountId: creditLine?.accountId ?? "", otherAccountId: debitLine?.accountId ?? "", siteId: debitLine?.siteId ?? null };
    case "TRANSFER": return { ...base, fromAccountId: creditLine?.accountId ?? "", toAccountId: debitLine?.accountId ?? "" };
    case "MANUAL_JOURNAL": return { voucherDate: base.voucherDate, narration: base.narration, referenceNo: base.referenceNo,
      lines: v.lines.map((l) => ({ accountId: l.accountId, debit: moneyString(l.debit), credit: moneyString(l.credit), siteId: l.siteId, narration: l.narration ?? "" })) };
    default: return null;
  }
}

/**
 * Finishes an entry in one step, following the organization's approval policy: with approval required it is sent for
 * approval; otherwise it is recorded through the ledger engine (postVoucher re-checks activation, gates and the period).
 */
export async function finishVoucher(tx: Tx, actor: Actor, id: string): Promise<"POSTED" | "PENDING_APPROVAL"> {
  if (await approvalRequired(tx, actor.orgId)) {
    await submitVoucher(tx, actor, id);
    return "PENDING_APPROVAL";
  }
  await postVoucher(tx, actor, id);
  return "POSTED";
}

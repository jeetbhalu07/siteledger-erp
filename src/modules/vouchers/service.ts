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
import { categoryForEntry } from "@/modules/categories/service";
import { approvalFingerprint, approvalNeedsFor, type ApprovalNeeds } from "@/modules/approvals/service";
import { countEntryDocuments } from "@/modules/attachments/service";
import { INTENTS, intentPayloads, isIntentKey, type IntentKey, type PaymentMode } from "./intents";

type Line = { accountId: string; debit: string; credit: string; siteId: string | null; narration: string | null };
type Meta = { categoryId: string | null; partyId: string | null; paymentMode: PaymentMode | null; siteId: string | null; repeatOfId: string | null };
type Built = { lines: Line[]; header: { voucherDate: string; narration: string | null; counterparty: string | null; referenceNo: string | null }; meta: Meta };
/** Who is entering: site-limited users cannot use restricted (office) categories. */
/** The member entering (ADR-0037): a supervisor cash account is used only by its holder or by someone who sees every site. */
export type EntryOpts = { allSites: boolean; membershipId?: string | null };

function assertCustody(a: { custodianMembershipId: string | null }, opts: EntryOpts, field: string) {
  if (a.custodianMembershipId && !opts.allSites && a.custodianMembershipId !== opts.membershipId) {
    throw new AppError("VALIDATION", "cash_custody_not_yours", { [field]: ["cash_custody_not_yours"] });
  }
}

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
export async function buildIntent(tx: Tx, orgId: string, intent: IntentKey, raw: unknown, opts: EntryOpts = { allSites: true }): Promise<Built> {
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
  const meta: Meta = { categoryId: null, partyId: null, paymentMode: null, siteId: site, repeatOfId: (p.repeatOfId as string | null | undefined) ?? null };
  if (meta.repeatOfId) {
    const src = await tx.voucher.findFirst({ where: { id: meta.repeatOfId, organizationId: orgId }, select: { intent: true, status: true } });
    // Only an entry that was finished can be repeated; the repeat is a new draft (no status or approval is copied).
    if (!src || src.intent !== intent || src.status === "DRAFT" || src.status === "CANCELLED") throw new AppError("VALIDATION", "voucher_repeat_unusable");
  }
  const L = (accountId: string, side: "dr" | "cr", siteId: string | null = null): Line =>
    ({ accountId, debit: side === "dr" ? amt : "0.00", credit: side === "cr" ? amt : "0.00", siteId, narration: null });

  switch (intent) {
    case "MONEY_IN":
    case "MONEY_OUT": {
      const m = await account(tx, orgId, p.moneyAccountId as string);
      let otherId = (p.otherAccountId as string | null | undefined) || null;
      if (p.categoryId) {
        const c = await categoryForEntry(tx, orgId, p.categoryId as string, { direction: intent === "MONEY_IN" ? "IN" : "OUT", allSites: opts.allSites });
        if (otherId && otherId !== c.accountId) throw new AppError("VALIDATION", "category_account_mismatch", { categoryId: ["category_account_mismatch"] });
        if (c.requiresSite && !site) throw new AppError("VALIDATION", "category_needs_site", { siteId: ["category_needs_site"] });
        otherId = c.accountId;
        meta.categoryId = c.id;
      }
      if (p.partyId) {
        const party = await tx.party.findFirst({ where: { id: p.partyId as string, organizationId: orgId, isActive: true }, select: { id: true } });
        if (!party) throw new AppError("VALIDATION", "party_unusable", { partyId: ["party_unusable"] });
        meta.partyId = party.id;
      }
      const mode = (p.paymentMode as PaymentMode | null | undefined) ?? null;
      if (mode) {
        // The way the money moved must match the account it moved through (cash is cash; bank, UPI and cheque are bank).
        const fits = mode === "OTHER" || (mode === "CASH" ? m.groupKey === "cash" : m.groupKey === "bank");
        if (!fits) throw new AppError("VALIDATION", "payment_mode_account_mismatch", { moneyAccountId: ["payment_mode_account_mismatch"] });
        meta.paymentMode = mode;
      }
      const o = await account(tx, orgId, otherId as string);
      if (!isMoneyGroup(m.groupKey)) throw new AppError("VALIDATION", "voucher_money_account_required", { moneyAccountId: ["voucher_money_account_required"] });
      assertCustody(m, opts, "moneyAccountId");
      if (isMoneyGroup(o.groupKey)) throw new AppError("VALIDATION", "voucher_use_transfer", { otherAccountId: ["voucher_use_transfer"] });
      if (isOwnerFundingGroup(o.groupKey)) throw new AppError("VALIDATION", "voucher_use_owner_entry", { otherAccountId: ["voucher_use_owner_entry"] });
      const siteForOther = o.accountClass === "INCOME" || o.accountClass === "EXPENSE" ? site : null;
      return { header, meta, lines: intent === "MONEY_IN" ? [L(m.id, "dr"), L(o.id, "cr", siteForOther)] : [L(o.id, "dr", siteForOther), L(m.id, "cr")] };
    }
    case "TRANSFER": {
      const from = await account(tx, orgId, p.fromAccountId as string);
      const to = await account(tx, orgId, p.toAccountId as string);
      if (!isMoneyGroup(from.groupKey) || !isMoneyGroup(to.groupKey)) throw new AppError("VALIDATION", "voucher_money_account_required");
      if (from.id === to.id) throw new AppError("VALIDATION", "voucher_same_account", { toAccountId: ["voucher_same_account"] });
      assertCustody(from, opts, "fromAccountId");
      assertCustody(to, opts, "toAccountId");
      return { header, meta, lines: [L(to.id, "dr"), L(from.id, "cr")] };
    }
    case "OWNER_CAPITAL_IN":
    case "OWNER_DRAWINGS": {
      const m = await account(tx, orgId, p.moneyAccountId as string);
      if (!isMoneyGroup(m.groupKey)) throw new AppError("VALIDATION", "voucher_money_account_required");
      assertCustody(m, opts, "moneyAccountId");
      const ownerAcc = await ownerAccount(tx, orgId, p.ownerId as string, intent === "OWNER_CAPITAL_IN" ? "CAPITAL" : "DRAWINGS");
      return { header, meta, lines: intent === "OWNER_CAPITAL_IN" ? [L(m.id, "dr"), L(ownerAcc, "cr")] : [L(ownerAcc, "dr"), L(m.id, "cr")] };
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
      return { header, meta, lines: [L(exp.id, "dr", exp.accountClass === "EXPENSE" ? site : null), L(credit, "cr")] };
    }
    case "OWNER_REIMBURSE": {
      const m = await account(tx, orgId, p.moneyAccountId as string);
      if (!isMoneyGroup(m.groupKey)) throw new AppError("VALIDATION", "voucher_money_account_required");
      assertCustody(m, opts, "moneyAccountId");
      const treatment = await getPolicy(tx, orgId, "owner.paidExpenseTreatment", p.voucherDate);
      if (treatment !== "PAYABLE") throw new AppError("CONFLICT", "voucher_gate_closed");
      const current = await ownerAccount(tx, orgId, p.ownerId as string, "CURRENT");
      return { header, meta, lines: [L(current, "dr"), L(m.id, "cr")] };
    }
    case "MANUAL_JOURNAL": {
      const lines = (p.lines as { accountId: string; debit: string; credit: string; siteId?: string | null; narration?: string | null }[]).map((l) => ({
        accountId: l.accountId, debit: moneyString(l.debit), credit: moneyString(l.credit), siteId: l.siteId ?? null, narration: l.narration ?? null,
      }));
      for (const l of lines) await account(tx, orgId, l.accountId);
      return { header, meta, lines };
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

/**
 * Two submits of the same key at the same moment (double tap, retry, offline resend) wait for each other here, so the
 * second one finds the first one's draft instead of failing on the unique key (or warning about its own twin).
 */
export async function lockClientKey(tx: Tx, orgId: string, clientKey: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`voucher-key:${orgId}:${clientKey}`}, 0))`;
}

export const draftInput = z.object({ intent: z.string(), payload: z.unknown() });

export async function createDraft(tx: Tx, actor: Actor, input: { intent: string; payload: unknown; clientKey?: string | null; allSites?: boolean; membershipId?: string | null; recurringTemplateId?: string | null }) {
  if (!isIntentKey(input.intent)) throw new AppError("VALIDATION", "voucher_intent_unknown");
  if (input.clientKey) {
    await lockClientKey(tx, actor.orgId, input.clientKey);
    // A repeated submit of the same form (double tap, network retry) returns the entry already created.
    const existing = await tx.voucher.findFirst({ where: { organizationId: actor.orgId, clientKey: input.clientKey } });
    if (existing) {
      if (existing.intent !== input.intent) throw new AppError("CONFLICT");
      return existing;
    }
  }
  const built = await buildIntent(tx, actor.orgId, input.intent, input.payload, { allSites: input.allSites ?? true, membershipId: input.membershipId ?? null });
  const total = totalOf(built.lines);
  const book = await ensureBusinessBook(tx, actor.orgId);
  const v = await tx.voucher.create({
    data: {
      organizationId: actor.orgId, bookId: book.id, voucherType: INTENTS[input.intent].voucherType, intent: input.intent,
      voucherDate: new Date(`${built.header.voucherDate}T00:00:00.000Z`), narration: built.header.narration, counterparty: built.header.counterparty,
      referenceNo: built.header.referenceNo, totalAmount: total, createdById: actor.userId, clientKey: input.clientKey ?? null, ...built.meta,
      recurringTemplateId: input.recurringTemplateId ?? null,
      lines: { create: built.lines.map((l, i) => ({ lineNo: i + 1, ...l })) },
    },
  });
  await recordAudit(tx, { ...auditBase(actor), action: "voucher.create", entity: "voucher", entityId: v.id, after: { intent: input.intent, total, voucherDate: built.header.voucherDate, ...built.meta } });
  return v;
}

export async function updateDraft(tx: Tx, actor: Actor, input: { id: string; version: number; payload: unknown; allSites?: boolean; membershipId?: string | null }) {
  const v = await load(tx, actor.orgId, input.id);
  if (v.status !== "DRAFT") throw new AppError("CONFLICT", "voucher_not_draft");
  if (v.version !== input.version) throw new AppError("CONFLICT");
  if (!isIntentKey(v.intent)) throw new AppError("VALIDATION", "voucher_intent_unknown");
  const built = await buildIntent(tx, actor.orgId, v.intent, input.payload, { allSites: input.allSites ?? true, membershipId: input.membershipId ?? null });
  const total = totalOf(built.lines);
  await tx.voucherLine.deleteMany({ where: { voucherId: v.id } });
  const updated = await tx.voucher.update({
    where: { id: v.id },
    data: {
      voucherDate: new Date(`${built.header.voucherDate}T00:00:00.000Z`), narration: built.header.narration, counterparty: built.header.counterparty,
      referenceNo: built.header.referenceNo, totalAmount: total, version: { increment: 1 }, ...built.meta,
      lines: { create: built.lines.map((l, i) => ({ lineNo: i + 1, ...l })) },
    },
  });
  await recordAudit(tx, { ...auditBase(actor), action: "voucher.update", entity: "voucher", entityId: v.id, before: { total: moneyString(v.totalAmount) }, after: { total } });
  return updated;
}

/** Whether the organization policy asks for approval of every entry (rules may add more; see voucherApprovalNeeds). */
export async function approvalRequired(tx: Tx, orgId: string) {
  return (await getPolicy(tx, orgId, "approval.vouchers"))?.required === true;
}

/** Whether this entry needs approval (policy or a matching rule) and whether a document must be attached first. */
export async function voucherApprovalNeeds(tx: Tx, orgId: string, id: string): Promise<ApprovalNeeds> {
  return approvalNeedsFor(tx, orgId, await load(tx, orgId, id));
}

async function assertDocuments(tx: Tx, orgId: string, id: string, needs: ApprovalNeeds) {
  if (needs.requireDocument && (await countEntryDocuments(tx, orgId, id)) === 0) throw new AppError("CONFLICT", "approval_document_required");
}

async function lockVoucher(tx: Tx, orgId: string, id: string) {
  await tx.$queryRaw`SELECT id FROM voucher WHERE organization_id = ${orgId}::uuid AND id = ${id}::uuid FOR UPDATE`;
}

export async function submitVoucher(tx: Tx, actor: Actor, id: string) {
  await lockVoucher(tx, actor.orgId, id);
  const v = await load(tx, actor.orgId, id);
  if (v.status !== "DRAFT") throw new AppError("CONFLICT", "voucher_not_draft");
  const needs = await approvalNeedsFor(tx, actor.orgId, v);
  if (!needs.required) throw new AppError("CONFLICT", "voucher_approval_not_required");
  await assertDocuments(tx, actor.orgId, id, needs);
  await tx.voucher.update({ where: { id }, data: { status: "PENDING_APPROVAL", submittedById: actor.userId, submittedAt: new Date(), version: { increment: 1 } } });
  await recordAudit(tx, { ...auditBase(actor), action: "voucher.submit", entity: "voucher", entityId: id, after: { byPolicy: needs.byPolicy, rules: needs.rules.map((r) => r.name) } });
}

export async function approveVoucher(tx: Tx, actor: Actor, id: string) {
  await lockVoucher(tx, actor.orgId, id);
  const v = await load(tx, actor.orgId, id);
  if (v.status !== "PENDING_APPROVAL") throw new AppError("CONFLICT", "voucher_not_pending");
  // Segregation of duties: the person who prepared an entry (or sent it) does not approve it. The DB checks it too.
  if (v.createdById === actor.userId || v.submittedById === actor.userId) throw new AppError("FORBIDDEN", "voucher_self_approval");
  await assertDocuments(tx, actor.orgId, id, await approvalNeedsFor(tx, actor.orgId, v));
  await tx.voucher.update({
    where: { id }, data: { status: "APPROVED", approvedById: actor.userId, approvedAt: new Date(), approvedFingerprint: approvalFingerprint(v), version: { increment: 1 } },
  });
  await recordAudit(tx, { ...auditBase(actor), action: "voucher.approve", entity: "voucher", entityId: id, after: { total: moneyString(v.totalAmount) } });
}

export async function returnToDraft(tx: Tx, actor: Actor, id: string, reason: string) {
  await lockVoucher(tx, actor.orgId, id);
  const v = await load(tx, actor.orgId, id);
  if (v.status !== "PENDING_APPROVAL" && v.status !== "APPROVED") throw new AppError("CONFLICT", "voucher_not_pending");
  // Back to a draft clears the approval: after any change it must be approved again.
  await tx.voucher.update({ where: { id }, data: { status: "DRAFT", approvedById: null, approvedAt: null, approvedFingerprint: null, version: { increment: 1 } } });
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
  if (v.categoryId) {
    // Only an approved category mapping reaches the books, and only with the account it was approved with.
    const c = await tx.entryCategory.findFirst({ where: { id: v.categoryId, organizationId: actor.orgId } });
    if (!c || c.status !== "APPROVED") throw new AppError("CONFLICT", "category_not_approved");
    if (!c.isActive) throw new AppError("CONFLICT", "category_inactive");
    if (!v.lines.some((l) => l.accountId === c.accountId)) throw new AppError("CONFLICT", "category_account_mismatch");
  }
  const needs = await approvalNeedsFor(tx, actor.orgId, v);
  if (needs.required && v.status !== "APPROVED") throw new AppError("CONFLICT", "voucher_needs_approval");
  if (!needs.required && !["DRAFT", "APPROVED"].includes(v.status)) throw new AppError("CONFLICT", "voucher_not_draft");
  // Stale approval guard: the approval covers exactly these figures. (Entries approved before P2-M7 have no fingerprint;
  // their lines were already frozen by voucher_line_guard.)
  if (v.status === "APPROVED" && v.approvedFingerprint && v.approvedFingerprint !== approvalFingerprint(v)) throw new AppError("CONFLICT", "voucher_approval_stale");
  await assertDocuments(tx, actor.orgId, id, needs);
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
export function payloadFromVoucher(v: { intent: string; voucherDate: Date; narration: string | null; counterparty: string | null; referenceNo: string | null; totalAmount: { toString(): string };
  categoryId?: string | null; partyId?: string | null; paymentMode?: string | null; siteId?: string | null; lines: { accountId: string; debit: { toString(): string }; credit: { toString(): string }; siteId: string | null; narration: string | null }[] }) {
  const base = { voucherDate: toYmd(v.voucherDate), narration: v.narration ?? "", counterparty: v.counterparty ?? "", referenceNo: v.referenceNo ?? "", amount: moneyString(v.totalAmount) };
  const debitLine = v.lines.find((l) => moneyString(l.debit) !== "0.00");
  const creditLine = v.lines.find((l) => moneyString(l.credit) !== "0.00");
  switch (v.intent) {
    case "MONEY_IN": return { ...base, ...quickOf(v), moneyAccountId: debitLine?.accountId ?? "", otherAccountId: creditLine?.accountId ?? "", siteId: v.siteId ?? creditLine?.siteId ?? null };
    case "MONEY_OUT": return { ...base, ...quickOf(v), moneyAccountId: creditLine?.accountId ?? "", otherAccountId: debitLine?.accountId ?? "", siteId: v.siteId ?? debitLine?.siteId ?? null };
    case "TRANSFER": return { ...base, fromAccountId: creditLine?.accountId ?? "", toAccountId: debitLine?.accountId ?? "" };
    case "MANUAL_JOURNAL": return { voucherDate: base.voucherDate, narration: base.narration, referenceNo: base.referenceNo,
      lines: v.lines.map((l) => ({ accountId: l.accountId, debit: moneyString(l.debit), credit: moneyString(l.credit), siteId: l.siteId, narration: l.narration ?? "" })) };
    default: return null;
  }
}

function quickOf(v: { categoryId?: string | null; partyId?: string | null; paymentMode?: string | null }) {
  return { categoryId: v.categoryId ?? null, partyId: v.partyId ?? null, paymentMode: v.paymentMode ?? null };
}

/**
 * Possible duplicates of a new entry (doc 15 N5): same kind, business date, amount, site, party and category (or other
 * account), not cancelled. Comparing the business date needs no time-window constant. The user may still save it.
 */
export async function findPossibleDuplicates(tx: Tx, orgId: string, intent: string, payload: unknown, opts: EntryOpts) {
  if (intent !== "MONEY_IN" && intent !== "MONEY_OUT") return [];
  const built = await buildIntent(tx, orgId, intent, payload, opts);
  const total = totalOf(built.lines);
  const money = built.lines.find((l) => (intent === "MONEY_IN" ? l.debit : l.credit) !== "0.00");
  const other = built.lines.find((l) => l !== money);
  return tx.voucher.findMany({
    where: {
      organizationId: orgId, intent, voucherDate: new Date(`${built.header.voucherDate}T00:00:00.000Z`), totalAmount: total,
      status: { not: "CANCELLED" }, siteId: built.meta.siteId, partyId: built.meta.partyId,
      ...(built.meta.categoryId ? { categoryId: built.meta.categoryId } : { lines: { some: { accountId: other?.accountId } } }),
    },
    orderBy: { createdAt: "desc" }, take: 5,
    select: { id: true, status: true, createdAt: true, totalAmount: true, narration: true },
  });
}

/**
 * Finishes an entry in one step, following the organization's approval policy: with approval required it is sent for
 * approval; otherwise it is recorded through the ledger engine (postVoucher re-checks activation, gates and the period).
 */
export async function finishVoucher(tx: Tx, actor: Actor, id: string): Promise<"POSTED" | "PENDING_APPROVAL"> {
  if ((await voucherApprovalNeeds(tx, actor.orgId, id)).required) {
    await submitVoucher(tx, actor, id);
    return "PENDING_APPROVAL";
  }
  await postVoucher(tx, actor, id);
  return "POSTED";
}

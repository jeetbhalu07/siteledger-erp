import "server-only";
import type { Tx } from "@/server/db";
import type { AuthContext } from "@/server/authz/authorize";
import { recordAudit } from "@/server/audit/service";
import { AppError } from "@/server/authz/errors";
import { istDateString } from "@/lib/dates";
import { money, moneyString } from "@/lib/money";
import type { Actor } from "@/modules/ledger/service";
import { auditBase, getPolicy, isActivated, writePolicy } from "@/modules/setup/service";
import { createMoneyAccount } from "@/modules/cashbank/service";
import { cashPosition } from "@/modules/reports/metrics/rojmel";
import { canSeeMoneyAccount } from "./access";

/**
 * Supervisor cash custody (ADR-0037) and day-end cash counts (ADR-0040).
 * N9 is unresolved: a count RECORDS the difference between counted and expected cash and nothing else. This module
 * never creates, changes or posts an entry, never adjusts a balance and never assumes a shortage/excess account.
 */

const day = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);

/** doc 15 #9: supervisor cash is on until the owner turns it off (a missing setting reads as on). */
export async function custodyEnabled(tx: Tx, orgId: string): Promise<boolean> {
  return (await getPolicy(tx, orgId, "cash.custody"))?.enabled ?? true;
}

export async function setCustodyEnabled(tx: Tx, actor: Actor, enabled: boolean) {
  await writePolicy(tx, actor, "cash.custody", { enabled }, istDateString(new Date()), null);
}

/** A dedicated cash account held by one member (ADR-0037). It starts at zero: cash reaches it only by a transfer. */
export async function createCustodyAccount(tx: Tx, actor: Actor, input: { membershipId: string; name: string; nameGu: string | null }) {
  if (!(await custodyEnabled(tx, actor.orgId))) throw new AppError("CONFLICT", "cash_custody_off");
  const member = await tx.membership.findFirst({ where: { id: input.membershipId, organizationId: actor.orgId, isActive: true } });
  if (!member) throw new AppError("VALIDATION", "cash_custody_member", { membershipId: ["cash_custody_member"] });
  const existing = await tx.account.findFirst({ where: { organizationId: actor.orgId, custodianMembershipId: member.id } });
  if (existing) throw new AppError("CONFLICT", "cash_custody_exists", { membershipId: ["cash_custody_exists"] });
  const account = await createMoneyAccount(tx, actor, { kind: "CASH", name: input.name, nameGu: input.nameGu, custodianMembershipId: member.id });
  await recordAudit(tx, { ...auditBase(actor), action: "cash.custody.create", entity: "account", entityId: account.id, after: { membershipId: member.id, code: account.code, name: account.name } });
  return account;
}

async function cashAccountFor(tx: Tx, auth: AuthContext, accountId: string) {
  const a = await tx.account.findFirst({ where: { id: accountId, organizationId: auth.orgId, groupKey: "cash", isGroup: false, book: { kind: "BUSINESS" } } });
  // Never confirm that an account the user may not see exists.
  if (!a || !canSeeMoneyAccount(auth, a)) throw new AppError("NOT_FOUND");
  return a;
}

/** Counts are kept with the month: a locked month's counts can be neither added nor reopened. */
async function assertMonthOpen(tx: Tx, orgId: string, date: string) {
  const p = await tx.accountingPeriod.findFirst({
    where: { organizationId: orgId, startDate: { lte: day(date) }, endDate: { gte: day(date) } }, include: { fiscalYear: true },
  });
  if (!p) throw new AppError("VALIDATION", "ledger_no_period");
  if (p.status !== "OPEN" || p.fiscalYear.status !== "OPEN") throw new AppError("CONFLICT", "cash_close_period_locked");
}

async function lockDay(tx: Tx, orgId: string, accountId: string, date: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cash-close:${orgId}:${accountId}:${date}`}, 0))`;
}

export type DayCloseInput = {
  accountId: string; date: string; counted: string; explanation: string | null; notes: string | null;
  /** The fingerprint of the expected cash the user was shown; the count is refused if the figures changed since. */
  fingerprint: string; attachmentIds: string[];
};

/**
 * Records a day-end cash count. Expected cash is read from the ledger inside this transaction; if entries changed
 * since the user looked, the count is refused (stale) and they see the new figure. One live count per account and day
 * (advisory lock + unique index). A difference needs an explanation. Nothing is posted.
 */
export async function submitDayClose(tx: Tx, actor: Actor, auth: AuthContext, input: DayCloseInput) {
  if (!(await isActivated(tx, auth.orgId))) throw new AppError("CONFLICT", "cash_close_not_active");
  if (input.date > istDateString(new Date())) throw new AppError("VALIDATION", "cash_close_future", { date: ["cash_close_future"] });
  const account = await cashAccountFor(tx, auth, input.accountId);
  if (account.status !== "ACTIVE") throw new AppError("CONFLICT", "cash_close_inactive");
  await assertMonthOpen(tx, auth.orgId, input.date);
  await lockDay(tx, auth.orgId, account.id, input.date);
  const live = await tx.cashDayClose.findFirst({ where: { organizationId: auth.orgId, accountId: account.id, closeDate: day(input.date), status: { not: "REOPENED" } } });
  if (live) throw new AppError("CONFLICT", "cash_close_exists");
  const pos = await cashPosition(tx, auth.orgId, account.id, input.date);
  if (pos.fingerprint !== input.fingerprint) throw new AppError("CONFLICT", "cash_close_stale");
  const counted = money(input.counted);
  const difference = counted.minus(money(pos.expected));
  const explanation = input.explanation?.trim() || null;
  if (!difference.isZero() && (!explanation || explanation.length < 3)) {
    throw new AppError("VALIDATION", "cash_close_explain", { explanation: ["cash_close_explain"] });
  }
  const row = await tx.cashDayClose.create({
    data: {
      organizationId: auth.orgId, accountId: account.id, closeDate: day(input.date),
      expectedAmount: pos.expected, countedAmount: moneyString(counted), difference: moneyString(difference),
      ledgerFingerprint: pos.fingerprint, explanation, notes: input.notes?.trim() || null, submittedById: auth.userId,
    },
  });
  if (input.attachmentIds.length) {
    // Only the uploader's own, not-yet-linked cash-count photos can be attached; they are kept with the count.
    const n = await tx.attachment.updateMany({
      where: { id: { in: input.attachmentIds }, organizationId: auth.orgId, purpose: "cash-count-document", uploadedById: auth.userId, ownerType: null, deletedAt: null },
      data: { ownerType: "cash_day_close", ownerId: row.id },
    });
    if (n.count !== new Set(input.attachmentIds).size) throw new AppError("VALIDATION", "cash_close_documents");
  }
  await recordAudit(tx, {
    ...auditBase(actor), action: "cash.close.submit", entity: "cash_day_close", entityId: row.id,
    after: { accountId: account.id, date: input.date, expected: pos.expected, counted: moneyString(counted), difference: moneyString(difference), documents: input.attachmentIds.length },
  });
  return { id: row.id, expected: pos.expected, difference: moneyString(difference) };
}

async function loadClose(tx: Tx, auth: AuthContext, id: string) {
  const c = await tx.cashDayClose.findFirst({ where: { id, organizationId: auth.orgId } });
  if (!c) throw new AppError("NOT_FOUND");
  await cashAccountFor(tx, auth, c.accountId);
  await tx.$queryRaw`SELECT id FROM cash_day_close WHERE id = ${c.id}::uuid FOR UPDATE`;
  return (await tx.cashDayClose.findUniqueOrThrow({ where: { id: c.id } }));
}

/** Review by someone other than the person who counted; refused while entries recorded since have changed the day. */
export async function reviewDayClose(tx: Tx, actor: Actor, auth: AuthContext, input: { id: string; note: string | null }) {
  const c = await loadClose(tx, auth, input.id);
  if (c.status !== "SUBMITTED") throw new AppError("CONFLICT", "cash_close_not_submitted");
  if (c.submittedById === auth.userId) throw new AppError("FORBIDDEN", "cash_close_own");
  const date = c.closeDate.toISOString().slice(0, 10);
  const pos = await cashPosition(tx, auth.orgId, c.accountId, date);
  if (pos.fingerprint !== c.ledgerFingerprint) throw new AppError("CONFLICT", "cash_close_changed");
  await tx.cashDayClose.update({ where: { id: c.id }, data: { status: "REVIEWED", reviewedById: auth.userId, reviewedAt: new Date(), reviewNote: input.note?.trim() || null } });
  await recordAudit(tx, { ...auditBase(actor), action: "cash.close.review", entity: "cash_day_close", entityId: c.id, before: { status: c.status }, after: { status: "REVIEWED", note: input.note?.trim() || null } });
}

/** Reopening keeps the count as history (status REOPENED) so the day can be counted again. Needs a reason; audited. */
export async function reopenDayClose(tx: Tx, actor: Actor, auth: AuthContext, input: { id: string; reason: string }) {
  const c = await loadClose(tx, auth, input.id);
  if (c.status === "REOPENED") throw new AppError("CONFLICT", "cash_close_reopened");
  const reason = input.reason.trim();
  if (reason.length < 3) throw new AppError("VALIDATION", "cash_close_reason", { reason: ["cash_close_reason"] });
  await assertMonthOpen(tx, auth.orgId, c.closeDate.toISOString().slice(0, 10));
  await tx.cashDayClose.update({ where: { id: c.id }, data: { status: "REOPENED", reopenedById: auth.userId, reopenedAt: new Date(), reopenReason: reason } });
  await recordAudit(tx, { ...auditBase(actor), action: "cash.close.reopen", entity: "cash_day_close", entityId: c.id, before: { status: c.status }, after: { status: "REOPENED", reason } });
}

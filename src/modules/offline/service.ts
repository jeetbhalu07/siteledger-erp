import "server-only";
import type { Tx } from "@/server/db";
import { AppError } from "@/server/authz/errors";
import type { Actor } from "@/modules/ledger/service";
import { createDraft, findPossibleDuplicates, lockClientKey } from "@/modules/vouchers/service";
import { linkEntryDocuments } from "@/modules/attachments/service";
import { submissionFingerprint } from "./fingerprint";

export { submissionFingerprint };

/**
 * Offline entry sync (Package 5, ADR-0035, ADR-0041). The server side of the browser queue.
 *
 * - It only ever makes a DRAFT through the voucher service (`createDraft`): nothing is sent for approval, approved,
 *   recorded or posted here, whatever the request says. There is no second ledger.
 * - The submission id (`clientKey`) is the idempotency key, under the same advisory lock as the online quick entry.
 *   A repeat returns the first draft (also after a lost response); a repeat with different contents is refused.
 * - Everything is checked again now: the caller's action wrapper re-checks the session, organization, membership and
 *   permission; this checks the owner of the queued item and the month, and `createDraft` checks sites, custody,
 *   accounts, categories, parties and gates exactly as for an online entry. Nothing is changed to make an item pass.
 */

export type OfflineScope = { allSites: boolean; membershipId: string };

export type OfflineEntryInput = {
  clientKey: string;
  intent: "MONEY_IN" | "MONEY_OUT" | "TRANSFER";
  payload: Record<string, unknown>;
  attachmentIds: string[];
  owner: { userId: string; orgId: string };
  confirmDuplicate: boolean;
};

export type OfflineSyncResult =
  | { status: "SYNCED"; id: string; voucherStatus: string; replay: boolean }
  | { status: "POSSIBLE_DUPLICATE"; matches: { id: string; status: string; createdAt: string }[] };

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

/** A draft dated in a closed month cannot be recorded later; refuse it now with the reason instead of storing it. */
async function assertMonthOpen(tx: Tx, orgId: string, date: unknown) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(date)) throw new AppError("VALIDATION", "errors.required");
  const p = await tx.accountingPeriod.findFirst({
    where: { organizationId: orgId, startDate: { lte: day(date) }, endDate: { gte: day(date) } }, include: { fiscalYear: true },
  });
  if (!p) throw new AppError("VALIDATION", "ledger_no_period");
  if (p.status !== "OPEN" || p.fiscalYear.status !== "OPEN") throw new AppError("CONFLICT", "ledger_period_locked");
}

export async function syncOfflineEntry(tx: Tx, actor: Actor, scope: OfflineScope, input: OfflineEntryInput): Promise<OfflineSyncResult> {
  // A queued item belongs to the person and organization that saved it. Another signed-in user (shared phone) or the
  // same user in another organization never sends it.
  if (input.owner.userId !== actor.userId || input.owner.orgId !== actor.orgId) throw new AppError("FORBIDDEN", "offline_owner_mismatch");

  const fingerprint = submissionFingerprint(input);
  await lockClientKey(tx, actor.orgId, input.clientKey);
  const known = await tx.voucher.findFirst({
    where: { organizationId: actor.orgId, clientKey: input.clientKey },
    select: { id: true, status: true, intent: true, createdById: true, clientFingerprint: true },
  });
  if (known) {
    // Never hand one user's entry to another, even with a guessed or copied id.
    if (known.createdById !== actor.userId) throw new AppError("CONFLICT", "voucher_key_conflict");
    if (known.intent !== input.intent || (known.clientFingerprint !== null && known.clientFingerprint !== fingerprint)) {
      throw new AppError("CONFLICT", "voucher_key_conflict");
    }
    return { status: "SYNCED", id: known.id, voucherStatus: known.status, replay: true };
  }

  await assertMonthOpen(tx, actor.orgId, input.payload.voucherDate);
  const opts = { allSites: scope.allSites, membershipId: scope.membershipId };
  if (!input.confirmDuplicate) {
    const matches = await findPossibleDuplicates(tx, actor.orgId, input.intent, input.payload, opts);
    if (matches.length) return { status: "POSSIBLE_DUPLICATE", matches: matches.map((m) => ({ id: m.id, status: m.status, createdAt: m.createdAt.toISOString() })) };
  }
  const v = await createDraft(tx, actor, { intent: input.intent, payload: input.payload, clientKey: input.clientKey, ...opts });
  await tx.voucher.update({ where: { id: v.id }, data: { clientFingerprint: fingerprint } });
  if (input.attachmentIds.length) await linkEntryDocuments(tx, actor, { voucherId: v.id, attachmentIds: input.attachmentIds });
  return { status: "SYNCED", id: v.id, voucherStatus: v.status, replay: false };
}

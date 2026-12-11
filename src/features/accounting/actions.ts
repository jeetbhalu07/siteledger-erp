"use server";

import { revalidatePath } from "next/cache";
import { defineAction, type ActionContext } from "@/server/actions/define-action";
import { assertSiteAccess, authorize } from "@/server/authz/authorize";
import type { Actor } from "@/modules/ledger/service";
import { setPeriodStatus } from "@/modules/ledger/service";
import {
  approveVoucher, voucherApprovalNeeds, cancelVoucher, createDraft, deleteDraft, findPossibleDuplicates, finishVoucher, lockClientKey, postVoucher, returnToDraft, reverseVoucher,
  submitVoucher, updateDraft,
} from "@/modules/vouchers/service";
import { saveAccount, setAccountStatus } from "@/modules/coa/service";
import { approveImport, archiveImport, cancelImport, commitImport, remapImport, reviewImport, stageManual } from "@/modules/imports/service";
import { linkEntryDocuments } from "@/modules/attachments/service";
import { assertCustodyForVoucher, assertVoucherInScope, payloadSiteIds } from "./scope";
import {
  accountSchema, accountStatusSchema, approveImportSchema, archiveImportSchema, batchIdSchema, entryIdSchema, entryReasonSchema, entryReverseSchema,
  entrySaveSchema, entryUpdateSchema, manualStageSchema, periodLockSchema, periodReopenSchema, quickEntrySchema, remapSchema,
} from "./schemas";

/**
 * Phase 1 accounting actions. Every one runs through defineAction (session → Zod → permission → RLS transaction);
 * the services audit inside the same transaction. Posting goes only through the voucher service → ledger engine.
 */

const actor = (ctx: ActionContext): Actor => ({ orgId: ctx.auth.orgId, userId: ctx.auth.userId, ip: ctx.info.ip, userAgent: ctx.info.userAgent, requestId: ctx.info.requestId });
const done = () => revalidatePath("/", "layout");

function checkSites(ctx: ActionContext, payload: Record<string, unknown>) {
  for (const siteId of payloadSiteIds(payload)) assertSiteAccess(ctx.auth, siteId);
}

async function finish(ctx: ActionContext, id: string) {
  // Recording needs voucher.post; sending for approval needs only voucher.create. finishVoucher picks per policy.
  const a = actor(ctx);
  if (!(await voucherApprovalNeeds(ctx.tx, a.orgId, id)).required) authorize(ctx.auth, "voucher.post");
  return finishVoucher(ctx.tx, a, id);
}

// ───────────── Entries ─────────────

export const saveEntryAction = defineAction({ schema: entrySaveSchema, permission: "voucher.create" }, async (input, ctx) => {
  checkSites(ctx, input.payload);
  const v = await createDraft(ctx.tx, actor(ctx), { intent: input.intent, payload: input.payload, clientKey: input.clientKey, allSites: ctx.auth.allSites, membershipId: ctx.auth.membershipId });
  const status = input.finish && v.status === "DRAFT" ? await finish(ctx, v.id) : v.status;
  done();
  return { id: v.id, status };
});

type Duplicate = { id: string; status: string; createdAt: string };

/**
 * Quick entry v2 (P2-M5). Same voucher path as every entry (draft → approval policy → ledger engine). Before the first
 * save of a key it looks for a possible duplicate and, unless the user confirmed, answers with the matches instead.
 * A repeat is a new draft with its own key; it only remembers which entry it repeated.
 */
export const saveQuickEntryAction = defineAction({ schema: quickEntrySchema, permission: "voucher.create" }, async (input, ctx) => {
  checkSites(ctx, input.payload);
  const repeatOf = typeof input.payload.repeatOfId === "string" ? input.payload.repeatOfId : null;
  if (repeatOf) await assertVoucherInScope(ctx.tx, ctx.auth, repeatOf);
  const opts = { allSites: ctx.auth.allSites, membershipId: ctx.auth.membershipId };
  await lockClientKey(ctx.tx, ctx.auth.orgId, input.clientKey);
  const known = await ctx.tx.voucher.findFirst({ where: { organizationId: ctx.auth.orgId, clientKey: input.clientKey }, select: { id: true } });
  if (!known && !input.confirmDuplicate) {
    const matches = await findPossibleDuplicates(ctx.tx, ctx.auth.orgId, input.intent, input.payload, opts);
    if (matches.length) {
      return { status: "POSSIBLE_DUPLICATE" as const, id: null, matches: matches.map((m): Duplicate => ({ id: m.id, status: m.status, createdAt: m.createdAt.toISOString() })) };
    }
  }
  const v = await createDraft(ctx.tx, actor(ctx), { intent: input.intent, payload: input.payload, clientKey: input.clientKey, ...opts });
  // A retried submit finds its entry already made (and its photos already linked).
  if (!known && input.attachmentIds.length) await linkEntryDocuments(ctx.tx, actor(ctx), { voucherId: v.id, attachmentIds: input.attachmentIds });
  const status = input.finish && v.status === "DRAFT" ? await finish(ctx, v.id) : v.status;
  done();
  return { status, id: v.id, matches: [] as Duplicate[] };
});

export const updateEntryAction = defineAction({ schema: entryUpdateSchema, permission: "voucher.create" }, async (input, ctx) => {
  await assertVoucherInScope(ctx.tx, ctx.auth, input.id);
  checkSites(ctx, input.payload);
  const v = await updateDraft(ctx.tx, actor(ctx), { id: input.id, version: input.version, payload: input.payload, allSites: ctx.auth.allSites, membershipId: ctx.auth.membershipId });
  const status = input.finish ? await finish(ctx, v.id) : v.status;
  done();
  return { id: v.id, status };
});

export const submitEntryAction = defineAction({ schema: entryIdSchema, permission: "voucher.create" }, async ({ id }, ctx) => {
  await assertVoucherInScope(ctx.tx, ctx.auth, id);
  await submitVoucher(ctx.tx, actor(ctx), id);
  done();
  return { id };
});

export const approveEntryAction = defineAction({ schema: entryIdSchema, permission: "voucher.approve" }, async ({ id }, ctx) => {
  await assertVoucherInScope(ctx.tx, ctx.auth, id);
  await assertCustodyForVoucher(ctx.tx, ctx.auth, id);
  await approveVoucher(ctx.tx, actor(ctx), id);
  done();
  return { id };
});

export const returnEntryAction = defineAction({ schema: entryReasonSchema, permission: "voucher.approve" }, async ({ id, reason }, ctx) => {
  await assertVoucherInScope(ctx.tx, ctx.auth, id);
  await returnToDraft(ctx.tx, actor(ctx), id, reason);
  done();
  return { id };
});

export const cancelEntryAction = defineAction({ schema: entryReasonSchema, permission: "voucher.create" }, async ({ id, reason }, ctx) => {
  await assertVoucherInScope(ctx.tx, ctx.auth, id);
  await cancelVoucher(ctx.tx, actor(ctx), id, reason);
  done();
  return { id };
});

export const postEntryAction = defineAction({ schema: entryIdSchema, permission: "voucher.post" }, async ({ id }, ctx) => {
  await assertVoucherInScope(ctx.tx, ctx.auth, id);
  await assertCustodyForVoucher(ctx.tx, ctx.auth, id);
  await postVoucher(ctx.tx, actor(ctx), id);
  done();
  return { id };
});

export const reverseEntryAction = defineAction({ schema: entryReverseSchema, permission: "voucher.reverse", stepUp: true }, async (input, ctx) => {
  await assertVoucherInScope(ctx.tx, ctx.auth, input.id);
  await assertCustodyForVoucher(ctx.tx, ctx.auth, input.id);
  const rev = await reverseVoucher(ctx.tx, actor(ctx), input);
  done();
  return { number: rev.voucherNumber };
});

export const deleteDraftAction = defineAction({ schema: entryIdSchema, permission: "voucher.create" }, async ({ id }, ctx) => {
  await assertVoucherInScope(ctx.tx, ctx.auth, id);
  await deleteDraft(ctx.tx, actor(ctx), id);
  done();
  return { id };
});

// ───────────── Account list ─────────────

export const saveAccountAction = defineAction({ schema: accountSchema, permission: "coa.manage" }, async (input, ctx) => {
  const row = await saveAccount(ctx.tx, actor(ctx), { ...input, id: input.id ?? undefined });
  done();
  return { id: row.id };
});

export const setAccountStatusAction = defineAction({ schema: accountStatusSchema, permission: "coa.manage" }, async ({ id, active }, ctx) => {
  await setAccountStatus(ctx.tx, actor(ctx), id, active ? "ACTIVE" : "INACTIVE");
  done();
  return { id };
});

// ───────────── Months ─────────────

export const lockPeriodAction = defineAction({ schema: periodLockSchema, permission: "period.manage" }, async ({ periodId }, ctx) => {
  await setPeriodStatus(ctx.tx, actor(ctx), { periodId, status: "LOCKED", reason: "lock" });
  done();
  return { periodId };
});

/** Reopening a locked month changes history that may already have been reported: reason + fresh confirmation. */
export const reopenPeriodAction = defineAction({ schema: periodReopenSchema, permission: "period.manage", stepUp: true }, async ({ periodId, reason }, ctx) => {
  await setPeriodStatus(ctx.tx, actor(ctx), { periodId, status: "OPEN", reason });
  done();
  return { periodId };
});

// ───────────── Imports ─────────────

export const stageManualAction = defineAction({ schema: manualStageSchema, permission: "import.run" }, async (input, ctx) => {
  const r = await stageManual(ctx.tx, actor(ctx), input);
  done();
  return { id: r.batch.id };
});

export const remapImportAction = defineAction({ schema: remapSchema, permission: "import.run" }, async ({ id, mapping }, ctx) => {
  await remapImport(ctx.tx, actor(ctx), id, mapping);
  done();
  return { id };
});

export const reviewImportAction = defineAction({ schema: batchIdSchema, permission: "import.run" }, async ({ id }, ctx) => {
  await reviewImport(ctx.tx, actor(ctx), id);
  done();
  return { id };
});

export const approveImportAction = defineAction({ schema: approveImportSchema, permission: "import.approve" }, async ({ id, acknowledgePossibleDuplicates }, ctx) => {
  await approveImport(ctx.tx, actor(ctx), id, { acknowledgePossibleDuplicates });
  done();
  return { id };
});

export const commitImportAction = defineAction({ schema: batchIdSchema, permission: "import.approve", stepUp: true }, async ({ id }, ctx) => {
  authorize(ctx.auth, "voucher.post");
  const r = await commitImport(ctx.tx, actor(ctx), id);
  done();
  return r;
});

export const cancelImportAction = defineAction({ schema: batchIdSchema, permission: "import.run" }, async ({ id }, ctx) => {
  await cancelImport(ctx.tx, actor(ctx), id);
  done();
  return { id };
});

export const archiveImportAction = defineAction({ schema: archiveImportSchema, permission: "import.run" }, async ({ id, reason }, ctx) => {
  await archiveImport(ctx.tx, actor(ctx), id, reason);
  done();
  return { id };
});

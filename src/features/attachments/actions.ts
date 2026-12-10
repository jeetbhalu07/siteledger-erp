"use server";

import { revalidatePath } from "next/cache";
import { defineAction, type ActionContext } from "@/server/actions/define-action";
import type { Actor } from "@/modules/ledger/service";
import { linkEntryDocuments, removeEntryDocument } from "@/modules/attachments/service";
import { assertVoucherInScope } from "@/features/accounting/scope";
import { linkDocumentsSchema, removeDocumentSchema } from "./schemas";

/** Bills and receipts of an entry (P2-M6). The entry must be one the user can see (site scope); files are their own uploads. */
const actor = (ctx: ActionContext): Actor => ({ orgId: ctx.auth.orgId, userId: ctx.auth.userId, ip: ctx.info.ip, userAgent: ctx.info.userAgent, requestId: ctx.info.requestId });

export const linkEntryDocumentsAction = defineAction({ schema: linkDocumentsSchema, permission: "voucher.create" }, async (input, ctx) => {
  await assertVoucherInScope(ctx.tx, ctx.auth, input.voucherId);
  const n = await linkEntryDocuments(ctx.tx, actor(ctx), input);
  revalidatePath("/", "layout");
  return { linked: n };
});

export const removeEntryDocumentAction = defineAction({ schema: removeDocumentSchema, permission: "voucher.create" }, async (input, ctx) => {
  await assertVoucherInScope(ctx.tx, ctx.auth, input.voucherId);
  await removeEntryDocument(ctx.tx, actor(ctx), input);
  revalidatePath("/", "layout");
  return { id: input.attachmentId };
});

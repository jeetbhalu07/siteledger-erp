"use server";

import { revalidatePath } from "next/cache";
import { defineAction, type ActionContext } from "@/server/actions/define-action";
import type { Actor } from "@/modules/ledger/service";
import { custodyAccountSchema, custodyPolicySchema, dayCloseSchema, reopenDayCloseSchema, reviewDayCloseSchema } from "@/modules/cash/schemas";
import { createCustodyAccount, reopenDayClose, reviewDayClose, setCustodyEnabled, submitDayClose } from "@/modules/cash/service";

/**
 * Supervisor cash (ADR-0037) and day-end cash counts (ADR-0040). None of these actions writes to the books: giving or
 * returning cash is an ordinary transfer entry, and a count only records the difference (N9).
 */
const actor = (ctx: ActionContext): Actor => ({ orgId: ctx.auth.orgId, userId: ctx.auth.userId, ip: ctx.info.ip, userAgent: ctx.info.userAgent, requestId: ctx.info.requestId });
const refresh = () => revalidatePath("/", "layout");

export const createCustodyAccountAction = defineAction({ schema: custodyAccountSchema, permission: "cashbank.manage" }, async (input, ctx) => {
  const a = await createCustodyAccount(ctx.tx, actor(ctx), input);
  refresh();
  return { id: a.id };
});

export const setCustodyPolicyAction = defineAction({ schema: custodyPolicySchema, permission: "accounting.policy.manage" }, async (input, ctx) => {
  await setCustodyEnabled(ctx.tx, actor(ctx), input.enabled);
  refresh();
  return { enabled: input.enabled };
});

export const submitDayCloseAction = defineAction({ schema: dayCloseSchema, permission: "cash.close" }, async (input, ctx) => {
  const r = await submitDayClose(ctx.tx, actor(ctx), ctx.auth, input);
  refresh();
  return r;
});

export const reviewDayCloseAction = defineAction({ schema: reviewDayCloseSchema, permission: "cash.close.review" }, async (input, ctx) => {
  await reviewDayClose(ctx.tx, actor(ctx), ctx.auth, input);
  refresh();
  return { id: input.id };
});

export const reopenDayCloseAction = defineAction({ schema: reopenDayCloseSchema, permission: "cash.close.review" }, async (input, ctx) => {
  await reopenDayClose(ctx.tx, actor(ctx), ctx.auth, input);
  refresh();
  return { id: input.id };
});

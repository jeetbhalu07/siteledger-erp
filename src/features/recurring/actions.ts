"use server";

import { revalidatePath } from "next/cache";
import { defineAction, type ActionContext } from "@/server/actions/define-action";
import { assertSiteAccess } from "@/server/authz/authorize";
import { AppError } from "@/server/authz/errors";
import { istDateString } from "@/lib/dates";
import type { Actor } from "@/modules/ledger/service";
import { recurringIdSchema, recurringStatusSchema, recurringTemplateSchema } from "@/modules/recurring/schemas";
import { generateDueDrafts, saveRecurringTemplate, setRecurringStatus } from "@/modules/recurring/service";

/** Recurring draft entries (P2-M7). Templates only ever make drafts; recording follows the normal entry path. */
const actor = (ctx: ActionContext): Actor => ({ orgId: ctx.auth.orgId, userId: ctx.auth.userId, ip: ctx.info.ip, userAgent: ctx.info.userAgent, requestId: ctx.info.requestId });
const today = () => istDateString(new Date());

export const saveRecurringTemplateAction = defineAction({ schema: recurringTemplateSchema, permission: "recurring.manage" }, async (input, ctx) => {
  if (input.payload.siteId) assertSiteAccess(ctx.auth, input.payload.siteId);
  const t = await saveRecurringTemplate(ctx.tx, actor(ctx), input, { allSites: ctx.auth.allSites, today: today() });
  revalidatePath("/", "layout");
  return { id: t.id, status: t.status };
});

export const setRecurringStatusAction = defineAction({ schema: recurringStatusSchema, permission: "recurring.manage" }, async (input, ctx) => {
  await setRecurringStatus(ctx.tx, actor(ctx), input, today());
  revalidatePath("/", "layout");
  return { id: input.id };
});

/** Makes the template's due drafts now (the same idempotent step the worker runs every morning). */
export const runRecurringNowAction = defineAction({ schema: recurringIdSchema, permission: "recurring.manage" }, async ({ id }, ctx) => {
  if (!(await ctx.tx.recurringTemplate.count({ where: { id, organizationId: ctx.auth.orgId } }))) throw new AppError("NOT_FOUND");
  const r = await generateDueDrafts(ctx.tx, ctx.auth.orgId, id, today(), { requestId: ctx.info.requestId });
  revalidatePath("/", "layout");
  return r;
});

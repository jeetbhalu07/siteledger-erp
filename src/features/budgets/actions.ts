"use server";

import { revalidatePath } from "next/cache";
import { defineAction, type ActionContext } from "@/server/actions/define-action";
import { assertSiteAccess } from "@/server/authz/authorize";
import { AppError } from "@/server/authz/errors";
import { istDateString } from "@/lib/dates";
import type { Actor } from "@/modules/ledger/service";
import { setPolicy } from "@/modules/setup/service";
import { budgetDecisionSchema, budgetDraftSchema, budgetIdSchema, thresholdsSchema } from "@/modules/budgets/schemas";
import { decideBudget, saveBudgetDraft, submitBudget, withdrawBudget } from "@/modules/budgets/service";

/**
 * Site budget actions. Site access is checked first: a site (or a revision of a site) outside the caller's scope
 * answers NOT_FOUND. Preparing needs budget.manage; deciding needs budget.approve and is never your own revision.
 */
const actor = (ctx: ActionContext): Actor => ({ orgId: ctx.auth.orgId, userId: ctx.auth.userId, ip: ctx.info.ip, userAgent: ctx.info.userAgent, requestId: ctx.info.requestId });
const done = () => revalidatePath("/", "layout");

function inScope(ctx: ActionContext, siteId: string) {
  try {
    assertSiteAccess(ctx.auth, siteId);
  } catch {
    throw new AppError("NOT_FOUND");
  }
}

async function revisionInScope(ctx: ActionContext, id: string) {
  const r = await ctx.tx.siteBudgetRevision.findFirst({ where: { id, organizationId: ctx.auth.orgId }, select: { siteId: true } });
  if (!r) throw new AppError("NOT_FOUND");
  inScope(ctx, r.siteId);
}

export const saveBudgetDraftAction = defineAction({ schema: budgetDraftSchema, permission: "budget.manage" }, async (input, ctx) => {
  inScope(ctx, input.siteId);
  const row = await saveBudgetDraft(ctx.tx, actor(ctx), input);
  done();
  return { id: row.id };
});

export const submitBudgetAction = defineAction({ schema: budgetIdSchema, permission: "budget.manage" }, async ({ id }, ctx) => {
  await revisionInScope(ctx, id);
  await submitBudget(ctx.tx, actor(ctx), id);
  done();
  return { id };
});

export const withdrawBudgetAction = defineAction({ schema: budgetIdSchema, permission: "budget.manage" }, async ({ id }, ctx) => {
  await revisionInScope(ctx, id);
  await withdrawBudget(ctx.tx, actor(ctx), id);
  done();
  return { id };
});

export const decideBudgetAction = defineAction({ schema: budgetDecisionSchema, permission: "budget.approve" }, async (input, ctx) => {
  await revisionInScope(ctx, input.id);
  await decideBudget(ctx.tx, actor(ctx), input);
  done();
  return { id: input.id };
});

/** Budget warning levels are the owner's decision (business.setup). Nothing is set until they choose. */
export const setBudgetThresholdsAction = defineAction({ schema: thresholdsSchema, permission: "business.setup" }, async (input, ctx) => {
  await setPolicy(ctx.tx, actor(ctx), "budget.warningThresholds", input, istDateString(new Date()), "budget warning levels");
  done();
  return input;
});

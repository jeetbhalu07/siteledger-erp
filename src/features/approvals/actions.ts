"use server";

import { revalidatePath } from "next/cache";
import { defineAction, type ActionContext } from "@/server/actions/define-action";
import type { Actor } from "@/modules/ledger/service";
import { approvalRuleActiveSchema, approvalRuleSchema } from "@/modules/approvals/schemas";
import { saveApprovalRule, setApprovalRuleActive } from "@/modules/approvals/service";

/** Approval rules (P2-M7): only the owner side (approval.rules.manage) sets them. Values are the owner's; none are seeded. */
const actor = (ctx: ActionContext): Actor => ({ orgId: ctx.auth.orgId, userId: ctx.auth.userId, ip: ctx.info.ip, userAgent: ctx.info.userAgent, requestId: ctx.info.requestId });

export const saveApprovalRuleAction = defineAction({ schema: approvalRuleSchema, permission: "approval.rules.manage" }, async (input, ctx) => {
  const r = await saveApprovalRule(ctx.tx, actor(ctx), input);
  revalidatePath("/", "layout");
  return { id: r.id };
});

export const setApprovalRuleActiveAction = defineAction({ schema: approvalRuleActiveSchema, permission: "approval.rules.manage" }, async (input, ctx) => {
  await setApprovalRuleActive(ctx.tx, actor(ctx), input);
  revalidatePath("/", "layout");
  return { id: input.id };
});

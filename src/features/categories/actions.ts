"use server";

import { revalidatePath } from "next/cache";
import { defineAction, type ActionContext } from "@/server/actions/define-action";
import type { Actor } from "@/modules/ledger/service";
import { activeSchema, categorySchema, costHeadSchema, idSchema, moveSchema, starterSchema } from "@/modules/categories/schemas";
import {
  addStarterCategories, approveCategory, moveCategory, saveCategory, saveCostHead, setCategoryActive, setCostHeadActive,
} from "@/modules/categories/service";

/** Categories and cost heads (ADR-0034). Managing needs category.manage; approving a mapping needs category.approve. */
const actor = (ctx: ActionContext): Actor => ({ orgId: ctx.auth.orgId, userId: ctx.auth.userId, ip: ctx.info.ip, userAgent: ctx.info.userAgent, requestId: ctx.info.requestId });
const done = () => revalidatePath("/", "layout");

export const saveCostHeadAction = defineAction({ schema: costHeadSchema, permission: "category.manage" }, async (input, ctx) => {
  const row = await saveCostHead(ctx.tx, actor(ctx), input);
  done();
  return { id: row.id };
});

export const setCostHeadActiveAction = defineAction({ schema: activeSchema, permission: "category.manage" }, async ({ id, active }, ctx) => {
  await setCostHeadActive(ctx.tx, actor(ctx), id, active);
  done();
  return { id };
});

export const saveCategoryAction = defineAction({ schema: categorySchema, permission: "category.manage" }, async (input, ctx) => {
  const row = await saveCategory(ctx.tx, actor(ctx), input);
  done();
  return { id: row.id, status: row.status };
});

export const approveCategoryAction = defineAction({ schema: idSchema, permission: "category.approve" }, async ({ id }, ctx) => {
  await approveCategory(ctx.tx, actor(ctx), id);
  done();
  return { id };
});

export const setCategoryActiveAction = defineAction({ schema: activeSchema, permission: "category.manage" }, async ({ id, active }, ctx) => {
  await setCategoryActive(ctx.tx, actor(ctx), id, active);
  done();
  return { id };
});

export const moveCategoryAction = defineAction({ schema: moveSchema, permission: "category.manage" }, async ({ id, to }, ctx) => {
  await moveCategory(ctx.tx, actor(ctx), id, to);
  done();
  return { id };
});

export const addStarterCategoriesAction = defineAction({ schema: starterSchema, permission: "category.manage" }, async ({ keys }, ctx) => {
  const r = await addStarterCategories(ctx.tx, actor(ctx), keys);
  done();
  return r;
});

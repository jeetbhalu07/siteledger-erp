"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defineAction, type ActionContext } from "@/server/actions/define-action";
import { assertSiteAccess } from "@/server/authz/authorize";
import { AppError } from "@/server/authz/errors";
import type { Actor } from "@/modules/ledger/service";
import {
  changeOrderSchema, changeOrderStatusSchema, milestoneSchema, progressSchema, siteFileSchema, siteSchema, siteStatusSchema,
} from "@/modules/sites/schemas";
import {
  addChangeOrder, archiveSiteFile, changeSiteStatus, createSite, decideChangeOrder, linkSiteFile, recordProgress, saveMilestone, updateSite,
} from "@/modules/sites/service";

/**
 * Site actions. Every action on an existing site checks the caller's site access first and answers NOT_FOUND
 * (never FORBIDDEN) for a site outside it, so ids of other sites are not confirmed.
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

export const createSiteAction = defineAction({ schema: siteSchema, permission: "site.create" }, async (input, ctx) => {
  const r = await createSite(ctx.tx, actor(ctx), input);
  // Someone limited to some sites who creates a site gets access to it.
  if (!ctx.auth.allSites) {
    await ctx.tx.membershipSite.upsert({
      where: { membershipId_siteId: { membershipId: ctx.auth.membershipId, siteId: r.id } }, update: {},
      create: { organizationId: ctx.auth.orgId, membershipId: ctx.auth.membershipId, siteId: r.id },
    });
  }
  done();
  return r;
});

export const updateSiteAction = defineAction(
  { schema: z.object({ id: z.uuid(), version: z.number().int().min(1), data: siteSchema }), permission: "site.manage" },
  async (input, ctx) => {
    inScope(ctx, input.id);
    const r = await updateSite(ctx.tx, actor(ctx), input);
    done();
    return r;
  },
);

export const changeSiteStatusAction = defineAction({ schema: siteStatusSchema, permission: "site.manage" }, async (input, ctx) => {
  inScope(ctx, input.id);
  await changeSiteStatus(ctx.tx, actor(ctx), input);
  done();
  return { id: input.id };
});

export const recordProgressAction = defineAction({ schema: progressSchema, permission: "site.progress" }, async (input, ctx) => {
  inScope(ctx, input.siteId);
  await recordProgress(ctx.tx, actor(ctx), input);
  done();
  return { siteId: input.siteId };
});

export const saveMilestoneAction = defineAction({ schema: milestoneSchema, permission: "site.progress" }, async (input, ctx) => {
  inScope(ctx, input.siteId);
  const r = await saveMilestone(ctx.tx, actor(ctx), input);
  done();
  return r;
});

export const addChangeOrderAction = defineAction({ schema: changeOrderSchema, permission: "site.manage" }, async (input, ctx) => {
  inScope(ctx, input.siteId);
  const r = await addChangeOrder(ctx.tx, actor(ctx), input);
  done();
  return r;
});

export const decideChangeOrderAction = defineAction({ schema: changeOrderStatusSchema, permission: "site.manage" }, async (input, ctx) => {
  const co = await ctx.tx.siteChangeOrder.findFirst({ where: { id: input.id, organizationId: ctx.auth.orgId }, select: { siteId: true } });
  if (!co) throw new AppError("NOT_FOUND");
  inScope(ctx, co.siteId);
  const r = await decideChangeOrder(ctx.tx, actor(ctx), input);
  done();
  return r;
});

export const linkSiteFileAction = defineAction({ schema: siteFileSchema, permission: "site.progress" }, async (input, ctx) => {
  inScope(ctx, input.siteId);
  // Documents (drawings, contracts) need site.manage; photos need site.progress (checked above).
  if (input.kind === "DOCUMENT" && !ctx.auth.permissions.has("site.manage")) throw new AppError("FORBIDDEN");
  await linkSiteFile(ctx.tx, actor(ctx), input);
  done();
  return { siteId: input.siteId };
});

export const archiveSiteFileAction = defineAction(
  { schema: z.object({ siteId: z.uuid(), attachmentId: z.uuid(), reason: z.string().trim().min(3, "ledger_reason_required").max(500) }), permission: "site.manage" },
  async (input, ctx) => {
    inScope(ctx, input.siteId);
    await archiveSiteFile(ctx.tx, actor(ctx), input);
    done();
    return { siteId: input.siteId };
  },
);

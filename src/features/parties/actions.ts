"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defineAction, type ActionContext } from "@/server/actions/define-action";
import type { Actor } from "@/modules/ledger/service";
import { partySchema } from "@/modules/parties/schemas";
import { createParty, setPartyActive, updateParty } from "@/modules/parties/service";

/** Party (client, supplier, contractor) actions. Parties are organization-wide master data, not site-scoped. */
const actor = (ctx: ActionContext): Actor => ({ orgId: ctx.auth.orgId, userId: ctx.auth.userId, ip: ctx.info.ip, userAgent: ctx.info.userAgent, requestId: ctx.info.requestId });
const done = () => revalidatePath("/", "layout");

export const createPartyAction = defineAction({ schema: partySchema, permission: "party.manage" }, async (input, ctx) => {
  const r = await createParty(ctx.tx, actor(ctx), input);
  if (r.status === "SAVED") done();
  return r;
});

export const updatePartyAction = defineAction(
  { schema: z.object({ id: z.uuid(), version: z.number().int().min(1), data: partySchema }), permission: "party.manage" },
  async (input, ctx) => {
    const r = await updateParty(ctx.tx, actor(ctx), input);
    if (r.status === "SAVED") done();
    return r;
  },
);

export const setPartyActiveAction = defineAction({ schema: z.object({ id: z.uuid(), active: z.boolean() }), permission: "party.manage" }, async (input, ctx) => {
  await setPartyActive(ctx.tx, actor(ctx), input.id, input.active);
  done();
  return { id: input.id };
});

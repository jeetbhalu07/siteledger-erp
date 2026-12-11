"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/server/actions/define-action";
import { assertSiteAccess } from "@/server/authz/authorize";
import { AppError } from "@/server/authz/errors";
import { hitRateLimit } from "@/server/security/rate-limit";
import { syncOfflineEntry } from "@/modules/offline/service";
import { assertVoucherInScope, payloadSiteIds } from "@/features/accounting/scope";
import { offlineEntrySchema } from "./schemas";

/** Technical abuse limit for the sync path (ADR-0035): far above what one person can enter, low enough to stop floods. */
const SYNC_LIMIT = { count: 240, windowSeconds: 10 * 60 };

/**
 * Sends one queued offline entry (Package 5). It always makes a draft — never approval, recording or posting — and the
 * server re-checks everything (ADR-0041). Server actions already refuse cross-site calls (proxy + Next.js origin check).
 */
export const syncOfflineEntryAction = defineAction({ schema: offlineEntrySchema, permission: "voucher.create" }, async (input, ctx) => {
  if (!(await hitRateLimit(`offline-sync:${ctx.auth.userId}`, SYNC_LIMIT.count, SYNC_LIMIT.windowSeconds)).allowed) throw new AppError("RATE_LIMITED");
  for (const siteId of payloadSiteIds(input.payload)) assertSiteAccess(ctx.auth, siteId);
  if (typeof input.payload.repeatOfId === "string") await assertVoucherInScope(ctx.tx, ctx.auth, input.payload.repeatOfId);
  const result = await syncOfflineEntry(
    ctx.tx,
    { orgId: ctx.auth.orgId, userId: ctx.auth.userId, ip: ctx.info.ip, userAgent: ctx.info.userAgent, requestId: ctx.info.requestId },
    { allSites: ctx.auth.allSites, membershipId: ctx.auth.membershipId },
    input,
  );
  if (result.status === "SYNCED" && !result.replay) revalidatePath("/", "layout");
  return result;
});

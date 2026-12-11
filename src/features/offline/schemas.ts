import { z } from "zod";

/** Shared by the browser queue and the sync action (the server validates again). Package 5, ADR-0041. */
export const offlineEntrySchema = z.object({
  clientKey: z.uuid(),
  intent: z.enum(["MONEY_IN", "MONEY_OUT", "TRANSFER"]),
  payload: z.record(z.string(), z.unknown()),
  attachmentIds: z.array(z.uuid()).max(20).default([]),
  /** Who saved the item on the device; it must be the signed-in user and active organization. */
  owner: z.object({ userId: z.uuid(), orgId: z.uuid() }),
  confirmDuplicate: z.boolean().default(false),
});

export type OfflineEntryRequest = z.infer<typeof offlineEntrySchema>;

import { z } from "zod";
import { amountString, ymdString } from "@/modules/ledger/validation";

/** Shared client/server schemas for supervisor cash and day-end cash counts (P2-M8/P2-M9). The server re-validates. */
const optText = (max: number) => z.string().trim().max(max).optional().nullable().transform((v) => v || null);

export const custodyAccountSchema = z.object({
  membershipId: z.uuid("errors.required"),
  name: z.string().trim().min(2, "errors.required").max(120),
  nameGu: optText(120),
});

export const custodyPolicySchema = z.object({ enabled: z.boolean() });

export const dayCloseSchema = z.object({
  accountId: z.uuid("errors.required"),
  date: ymdString,
  counted: amountString,
  explanation: optText(500),
  notes: optText(1000),
  fingerprint: z.string().min(1).max(200),
  attachmentIds: z.array(z.uuid()).max(10).default([]),
});

export const reviewDayCloseSchema = z.object({ id: z.uuid(), note: optText(500) });
export const reopenDayCloseSchema = z.object({ id: z.uuid(), reason: z.string().trim().min(3, "cash_close_reason").max(500) });

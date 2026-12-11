import { z } from "zod";
import { amountString, ymdString } from "@/modules/ledger/validation";

/** A recurring expense/receipt template (P2-M7). The payload is a quick-entry payload without the date. */
const optionalId = z.union([z.uuid(), z.literal(""), z.null()]).optional().transform((v) => v || null);

export const recurringPayloadSchema = z.object({
  amount: amountString.refine((v) => !/^0+(\.0+)?$/u.test(v), "ledger_amount_positive"),
  categoryId: z.uuid("errors.required"),
  siteId: optionalId,
  partyId: optionalId,
  paymentMode: z.enum(["CASH", "BANK", "UPI", "CHEQUE", "OTHER"]),
  moneyAccountId: z.uuid("errors.required"),
  narration: z.string().trim().max(500).optional().transform((v) => v ?? ""),
});
export type RecurringPayload = z.output<typeof recurringPayloadSchema>;

export const recurringTemplateSchema = z.object({
  id: z.uuid().optional(),
  version: z.number().int().min(1).optional(),
  name: z.string().trim().min(2, "errors.required").max(80),
  intent: z.enum(["MONEY_OUT", "MONEY_IN"]),
  payload: recurringPayloadSchema,
  frequency: z.enum(["MONTHLY", "WEEKLY"]),
  dayOfMonth: z.number().int().min(1).max(31).nullable(),
  weekday: z.number().int().min(0).max(6).nullable(),
  startDate: ymdString,
  endDate: z.union([ymdString, z.literal(""), z.null()]).optional().transform((v) => v || null),
}).superRefine((v, ctx) => {
  if (v.frequency === "MONTHLY" && v.dayOfMonth == null) ctx.addIssue({ code: "custom", path: ["dayOfMonth"], message: "errors.required" });
  if (v.frequency === "WEEKLY" && v.weekday == null) ctx.addIssue({ code: "custom", path: ["weekday"], message: "errors.required" });
  if (v.endDate && v.endDate < v.startDate) ctx.addIssue({ code: "custom", path: ["endDate"], message: "recurring_end_before_start" });
});
export type RecurringTemplateInput = z.output<typeof recurringTemplateSchema>;

export const recurringStatusSchema = z.object({ id: z.uuid(), version: z.number().int().min(1), status: z.enum(["ACTIVE", "PAUSED", "ENDED"]) });
export const recurringIdSchema = z.object({ id: z.uuid() });

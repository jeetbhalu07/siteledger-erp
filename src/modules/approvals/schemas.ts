import { z } from "zod";
import { amountString } from "@/modules/ledger/validation";

/** Approval rules (P2-M7). Every condition is optional; the conditions that are set must all match. */
export const RULE_INTENTS = ["MONEY_OUT", "MONEY_IN", "TRANSFER"] as const;

const optionalId = z.union([z.uuid(), z.literal(""), z.null()]).optional().transform((v) => v || null);

export const approvalRuleSchema = z.object({
  id: z.uuid().optional(),
  version: z.number().int().min(1).optional(),
  name: z.string().trim().min(2, "errors.required").max(80),
  intent: z.union([z.enum(RULE_INTENTS), z.literal(""), z.null()]).optional().transform((v) => v || null),
  minAmount: z.union([amountString.refine((v) => !/^0+(\.0+)?$/u.test(v), "ledger_amount_positive"), z.literal(""), z.null()]).optional().transform((v) => v || null),
  categoryId: optionalId,
  siteId: optionalId,
  requireDocument: z.boolean(),
});
export type ApprovalRuleInput = z.output<typeof approvalRuleSchema>;

export const approvalRuleActiveSchema = z.object({ id: z.uuid(), version: z.number().int().min(1), active: z.boolean() });

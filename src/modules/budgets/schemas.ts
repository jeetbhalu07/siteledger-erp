import { z } from "zod";
import { amountString, ymdString } from "@/modules/ledger/validation";

/** Site budgets (P2-M4): a series of revisions per site; revision 1 is the original budget. */

export const budgetLineSchema = z.object({
  costHeadId: z.uuid("errors.required"),
  amount: amountString,
  note: z.string().trim().max(200).nullish().or(z.literal("")).transform((v) => v || null),
});

export const budgetDraftSchema = z.object({
  siteId: z.uuid(),
  /** Present when changing an existing draft revision. */
  revisionId: z.uuid().optional(),
  version: z.number().int().min(1).optional(),
  effectiveFrom: ymdString,
  reason: z.string().trim().max(500).nullish().or(z.literal("")).transform((v) => v || null),
  lines: z.array(budgetLineSchema).min(1, "budget_lines_required").max(50),
});
export type BudgetDraftInput = z.output<typeof budgetDraftSchema>;

export const budgetIdSchema = z.object({ id: z.uuid() });
export const budgetDecisionSchema = z.object({
  id: z.uuid(),
  approve: z.boolean(),
  note: z.string().trim().max(500).nullish().or(z.literal("")).transform((v) => v || null),
});

export const thresholdsSchema = z.object({
  warnPct: z.number().int().min(1).max(1000),
  overPct: z.number().int().min(1).max(1000),
}).refine((v) => v.warnPct <= v.overPct, { path: ["overPct"], message: "budget_threshold_order" });

export type BudgetLevel = "NONE" | "OK" | "WARN" | "OVER";

import { z } from "zod";

/**
 * Cost heads and entry categories (ADR-0034). Shared by the client and the server; the server re-validates and also
 * checks the chosen account against the organization's chart (categoryAccountProblem).
 */

export const COST_HEAD_KINDS = ["LABOUR", "MATERIAL", "SUBCONTRACT", "MACHINERY", "TRANSPORT", "OTHER_DIRECT", "OVERHEAD"] as const;
export type CostHeadKind = (typeof COST_HEAD_KINDS)[number];
export const CATEGORY_DIRECTIONS = ["IN", "OUT"] as const;
export type CategoryDirection = (typeof CATEGORY_DIRECTIONS)[number];

const name = z.string().trim().min(1, "errors.required").max(80);
const optionalText = (max: number) => z.string().trim().max(max).nullish().or(z.literal("")).transform((v) => v || null);
const optionalId = z.uuid().nullish().or(z.literal("")).transform((v) => v || null);

export const costHeadSchema = z.object({
  id: z.uuid().optional(),
  version: z.number().int().min(1).optional(),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9-]{0,11}$/u, "cost_head_code_format"),
  name,
  nameGu: optionalText(80),
  kind: z.enum(COST_HEAD_KINDS),
});
export type CostHeadInput = z.output<typeof costHeadSchema>;

export const categorySchema = z.object({
  id: z.uuid().optional(),
  version: z.number().int().min(1).optional(),
  name,
  nameGu: optionalText(80),
  direction: z.enum(CATEGORY_DIRECTIONS),
  accountId: z.uuid("errors.required"),
  costHeadId: optionalId,
  requiresSite: z.boolean(),
  restricted: z.boolean(),
});
export type CategoryInput = z.output<typeof categorySchema>;

export const idSchema = z.object({ id: z.uuid() });
export const activeSchema = z.object({ id: z.uuid(), active: z.boolean() });
export const moveSchema = z.object({ id: z.uuid(), to: z.enum(["up", "down"]) });
export const starterSchema = z.object({ keys: z.array(z.string().max(40)).min(1, "category_starter_pick").max(40) });

/** One category per direction and name, whatever the spacing, case or punctuation. */
export function categoryNameKey(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");
}

type AccountShape = { accountClass: string; groupKey: string; isGroup: boolean; status: string; bookKind: string };

/**
 * Which accounts a category may use. Keeps money movements apart:
 * - cash/bank accounts are never a category (that is a transfer);
 * - owner funding is never a category (owner entries are their own intents, gates G1/G3);
 * - construction revenue is never a category: client money before a bill is an advance (doc 08 §4 rule 6);
 * - money in never goes to an expense, money out never to income.
 * A cost head (site cost tracking) only fits an expense account.
 */
export function categoryAccountProblem(direction: CategoryDirection, a: AccountShape, withCostHead: boolean): string | null {
  if (a.bookKind !== "BUSINESS" || a.isGroup || a.status !== "ACTIVE") return "ledger_account_unusable";
  if (a.groupKey === "cash" || a.groupKey === "bank") return "category_not_money_account";
  if (a.groupKey === "owner_funding" || a.groupKey === "owner_funding_liability") return "category_not_owner_funding";
  if (a.groupKey === "construction_revenue") return "category_revenue_through_bills";
  if (direction === "IN" && a.accountClass === "EXPENSE") return "category_in_not_expense";
  if (direction === "OUT" && a.accountClass === "INCOME") return "category_out_not_income";
  if (withCostHead && a.accountClass !== "EXPENSE") return "category_cost_head_expense_only";
  return null;
}

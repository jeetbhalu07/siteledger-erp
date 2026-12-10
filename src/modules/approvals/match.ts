import { money, moneyString } from "@/lib/money";

/** Pure rule matching (P2-M7), shared by the server (authoritative) and the entry screens (to label the main button). */
export type VoucherFacts = {
  intent: string; totalAmount: { toString(): string }; categoryId: string | null; siteId: string | null;
  lines: { siteId: string | null }[];
};

export type RuleConditions = { intent: string | null; minAmount: { toString(): string } | null; categoryId: string | null; siteId: string | null };

/** Every condition that is set must hold. Amount: the entry total is at or above the rule's amount. */
export function ruleMatches(rule: RuleConditions, v: VoucherFacts): boolean {
  if (rule.intent && rule.intent !== v.intent) return false;
  if (rule.minAmount && money(moneyString(v.totalAmount)).lt(money(moneyString(rule.minAmount)))) return false;
  if (rule.categoryId && rule.categoryId !== v.categoryId) return false;
  if (rule.siteId && rule.siteId !== v.siteId && !v.lines.some((l) => l.siteId === rule.siteId)) return false;
  return true;
}

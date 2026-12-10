import { money } from "@/lib/money";
import type { BudgetLevel } from "./schemas";

/**
 * Where spending stands against a budget, using the warning levels the owner set. Without levels (not yet decided)
 * there is no warning at all: the suggested 80/100 % are never applied silently.
 */
export function budgetLevel(spent: string, budget: string, thresholds: { warnPct: number; overPct: number } | null): BudgetLevel {
  if (!thresholds) return "NONE";
  const b = money(budget);
  const s = money(spent);
  if (b.isZero()) return s.greaterThan(0) ? "OVER" : "OK";
  // spent × 100 ≥ budget × pct, compared exactly (no division, no rounding).
  if (s.times(100).greaterThanOrEqualTo(b.times(thresholds.overPct))) return "OVER";
  if (s.times(100).greaterThanOrEqualTo(b.times(thresholds.warnPct))) return "WARN";
  return "OK";
}

/** Share of the budget spent, as a whole percent for display (null when there is no budget). */
export function spentPercent(spent: string, budget: string): number | null {
  const b = money(budget);
  if (b.isZero()) return null;
  return money(spent).times(100).dividedBy(b).toDecimalPlaces(0).toNumber();
}

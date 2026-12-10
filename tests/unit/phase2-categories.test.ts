import { describe, expect, it } from "vitest";
import { partyNameKey } from "@/modules/parties/schemas";
import { categoryAccountProblem, categoryNameKey, categorySchema, costHeadSchema } from "@/modules/categories/schemas";
import { STARTER_CATEGORIES, STARTER_COST_HEADS } from "@/modules/categories/starters";
import { budgetLevel, spentPercent } from "@/modules/budgets/levels";
import { budgetDraftSchema, thresholdsSchema } from "@/modules/budgets/schemas";
import { CHART_TEMPLATES } from "@/modules/coa/templates";
import { POLICIES } from "@/modules/setup/policy-registry";

const acct = (over: Partial<{ accountClass: string; groupKey: string; isGroup: boolean; status: string; bookKind: string }>) => ({
  accountClass: "EXPENSE", groupKey: "site_direct", isGroup: false, status: "ACTIVE", bookKind: "BUSINESS", ...over,
});

describe("category account rules", () => {
  it("accepts an expense for money paid, with or without a cost head", () => {
    expect(categoryAccountProblem("OUT", acct({}), true)).toBeNull();
    expect(categoryAccountProblem("OUT", acct({}), false)).toBeNull();
  });
  it("keeps transfers, owner money and contract revenue out", () => {
    expect(categoryAccountProblem("OUT", acct({ accountClass: "ASSET", groupKey: "cash" }), false)).toBe("category_not_money_account");
    expect(categoryAccountProblem("IN", acct({ accountClass: "ASSET", groupKey: "bank" }), false)).toBe("category_not_money_account");
    expect(categoryAccountProblem("IN", acct({ accountClass: "EQUITY", groupKey: "owner_funding" }), false)).toBe("category_not_owner_funding");
    expect(categoryAccountProblem("IN", acct({ accountClass: "LIABILITY", groupKey: "owner_funding_liability" }), false)).toBe("category_not_owner_funding");
    expect(categoryAccountProblem("IN", acct({ accountClass: "INCOME", groupKey: "construction_revenue" }), false)).toBe("category_revenue_through_bills");
  });
  it("matches the direction and restricts cost heads to expenses", () => {
    expect(categoryAccountProblem("IN", acct({}), false)).toBe("category_in_not_expense");
    expect(categoryAccountProblem("OUT", acct({ accountClass: "INCOME", groupKey: "other_income" }), false)).toBe("category_out_not_income");
    expect(categoryAccountProblem("IN", acct({ accountClass: "LIABILITY", groupKey: "advances" }), true)).toBe("category_cost_head_expense_only");
    expect(categoryAccountProblem("IN", acct({ accountClass: "LIABILITY", groupKey: "advances" }), false)).toBeNull();
  });
  it("refuses group, inactive and personal-book accounts", () => {
    expect(categoryAccountProblem("OUT", acct({ isGroup: true }), false)).toBe("ledger_account_unusable");
    expect(categoryAccountProblem("OUT", acct({ status: "INACTIVE" }), false)).toBe("ledger_account_unusable");
    expect(categoryAccountProblem("OUT", acct({ bookKind: "PERSONAL" }), false)).toBe("ledger_account_unusable");
  });
  it("compares names regardless of case, spacing and punctuation (Gujarati too)", () => {
    expect(categoryNameKey(" Labour  Wages ")).toBe(categoryNameKey("labour-wages"));
    expect(categoryNameKey("મજૂરી")).toBe("મજૂરી");
  });
  it("validates cost head codes and keeps category ids as uuids", () => {
    expect(costHeadSchema.safeParse({ code: "lab-1", name: "Labour", kind: "LABOUR" }).success).toBe(true);
    expect(costHeadSchema.safeParse({ code: "bad code", name: "x", kind: "LABOUR" }).success).toBe(false);
    expect(categorySchema.safeParse({ name: "X", direction: "OUT", accountId: "nope", requiresSite: false, restricted: false }).success).toBe(false);
  });
});

describe("starter list", () => {
  const roles = new Set(Object.values(CHART_TEMPLATES).flatMap((t) => t.accounts.map((a) => a.role).filter(Boolean)));
  const heads = new Set(STARTER_COST_HEADS.map((h) => h.code));
  it("maps every starter to an account role in the chart templates, never a code", () => {
    for (const c of STARTER_CATEGORIES) {
      expect(roles.has(c.role), c.key).toBe(true);
      expect(c.role).toMatch(/^[A-Z_]+$/);
    }
  });
  it("uses known cost heads, only on money-out categories, and names in both languages", () => {
    for (const c of STARTER_CATEGORIES) {
      if (c.costHead) expect(heads.has(c.costHead), c.key).toBe(true);
      if (c.direction === "IN") expect(c.costHead).toBeNull();
      expect(c.name && c.nameGu).toBeTruthy();
    }
    expect(new Set(STARTER_CATEGORIES.map((c) => c.key)).size).toBe(STARTER_CATEGORIES.length);
  });
  it("has no revenue category: client money before a bill is an advance", () => {
    expect(STARTER_CATEGORIES.some((c) => c.role === "CONTRACT_REVENUE")).toBe(false);
    expect(STARTER_CATEGORIES.find((c) => c.key === "client_advance")?.role).toBe("CLIENT_ADVANCE");
  });
});

describe("budget levels", () => {
  const t = { warnPct: 80, overPct: 100 };
  it("shows nothing until the owner sets the levels", () => {
    expect(budgetLevel("999999.00", "1.00", null)).toBe("NONE");
  });
  it("compares exactly at the boundaries", () => {
    expect(budgetLevel("79.99", "100.00", t)).toBe("OK");
    expect(budgetLevel("80.00", "100.00", t)).toBe("WARN");
    expect(budgetLevel("99.99", "100.00", t)).toBe("WARN");
    expect(budgetLevel("100.00", "100.00", t)).toBe("OVER");
    expect(budgetLevel("0.01", "0.00", t)).toBe("OVER");
    expect(budgetLevel("0.00", "0.00", t)).toBe("OK");
  });
  it("rounds the displayed share and has none without a budget", () => {
    expect(spentPercent("1.00", "3.00")).toBe(33);
    expect(spentPercent("5.00", "0.00")).toBeNull();
  });
  it("the suggested levels are an owner decision with no default applied", () => {
    const p = POLICIES["budget.warningThresholds"];
    expect(p.class).toBe("OWNER_DECISION");
    expect(thresholdsSchema.safeParse({ warnPct: 90, overPct: 80 }).success).toBe(false);
  });
  it("budget lines keep money as strings with at most 2 decimals", () => {
    const base = { siteId: "0193e1e2-0000-7000-8000-000000000001", effectiveFrom: "2026-04-01" };
    const head = "0193e1e2-0000-7000-8000-000000000002";
    expect(budgetDraftSchema.safeParse({ ...base, lines: [{ costHeadId: head, amount: "10.125" }] }).success).toBe(false);
    const ok = budgetDraftSchema.parse({ ...base, lines: [{ costHeadId: head, amount: "10.50" }] });
    expect(typeof ok.lines[0]!.amount).toBe("string");
  });
});

describe("Gujarati name keys keep vowel signs (matras)", () => {
  // "મજૂરી" (labour) and "મજર" differ only by vowel signs; they must not be treated as the same name.
  it("category names: fixed in PR 2", () => {
    expect(categoryNameKey("મજૂરી")).not.toBe(categoryNameKey("મજર"));
    expect(categoryNameKey("કાચો માલ")).toBe(categoryNameKey("કાચો-માલ"));
  });
  // KNOWN ISSUE FU-1 (docs/PROGRESS.md "Tracked follow-ups"): partyNameKey (PR 1) still drops vowel signs, so the
  // duplicate-party warning can be over-broad. `it.fails` keeps this visible: when FU-1 is fixed this test starts to
  // pass, Vitest reports it as a failure, and it must be turned into a normal `it`.
  it.fails("party names: FU-1 open — partyNameKey drops Gujarati vowel signs", () => {
    expect(partyNameKey("મજૂરી")).not.toBe(partyNameKey("મજર"));
  });
});

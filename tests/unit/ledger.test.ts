import { describe, expect, it } from "vitest";
import { daysInMonth, fiscalYearContaining, fiscalYearStarting, isValidYmd, monthlyPeriods } from "@/modules/ledger/fiscal";
import { checkLines, postEntryInput } from "@/modules/ledger/validation";
import { moneyString } from "@/lib/money";

describe("financial-year maths", () => {
  it("April start gives the Indian FY", () => {
    expect(fiscalYearContaining("2026-04-01", 4)).toEqual({ label: "2026-27", start: "2026-04-01", end: "2027-03-31" });
    expect(fiscalYearContaining("2027-03-31", 4).label).toBe("2026-27");
    expect(fiscalYearContaining("2026-03-31", 4).label).toBe("2025-26");
  });
  it("supports any configured start month", () => {
    expect(fiscalYearStarting(2026, 1)).toEqual({ label: "2026", start: "2026-01-01", end: "2026-12-31" });
    expect(fiscalYearContaining("2026-06-30", 7)).toEqual({ label: "2025-26", start: "2025-07-01", end: "2026-06-30" });
    expect(() => fiscalYearStarting(2026, 13)).toThrow();
  });
  it("builds twelve contiguous monthly periods, including leap February", () => {
    const p = monthlyPeriods("2027-04-01");
    expect(p).toHaveLength(12);
    expect(p[10]).toEqual({ periodNo: 11, start: "2028-02-01", end: "2028-02-29" });
    for (let i = 1; i < 12; i++) expect(p[i]!.start > p[i - 1]!.end).toBe(true);
    expect(() => monthlyPeriods("2026-04-02")).toThrow();
  });
  it("validates calendar dates", () => {
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(isValidYmd("2026-02-29")).toBe(false);
    expect(isValidYmd("2028-02-29")).toBe(true);
    expect(isValidYmd("2026-4-1")).toBe(false);
  });
});

describe("journal balance rules", () => {
  it("accepts balanced entries using exact decimals", () => {
    const r = checkLines([{ debit: "0.10", credit: "0" }, { debit: "0.20", credit: "0" }, { debit: "0", credit: "0.30" }]);
    expect(r.ok && moneyString(r.total)).toBe("0.30");
  });
  it("rejects unbalanced, one-line, two-sided and empty lines", () => {
    expect(checkLines([{ debit: "100", credit: "0" }, { debit: "0", credit: "99.99" }])).toMatchObject({ ok: false, code: "ledger_unbalanced" });
    expect(checkLines([{ debit: "1", credit: "0" }])).toMatchObject({ ok: false, code: "ledger_too_few_lines" });
    expect(checkLines([{ debit: "1", credit: "1" }, { debit: "0", credit: "0" }])).toMatchObject({ ok: false, code: "ledger_line_one_side", lineIndex: 0 });
    expect(checkLines([{ debit: "1", credit: "0" }, { debit: "0", credit: "0" }])).toMatchObject({ ok: false, code: "ledger_line_one_side", lineIndex: 1 });
  });
  it("accepts money only as decimal strings with at most 2 places", () => {
    const base = { entryDate: "2026-05-01", voucherType: "JOURNAL", intent: "MANUAL_JOURNAL", affectsPnl: true, idempotencyKey: "k-12345678" };
    const acc = "0199c2b4-6f3a-7a00-8000-000000000001";
    expect(postEntryInput.safeParse({ ...base, lines: [{ accountId: acc, debit: "1.5" }, { accountId: acc, credit: "1.5" }] }).success).toBe(true);
    expect(postEntryInput.safeParse({ ...base, lines: [{ accountId: acc, debit: 1.5 }, { accountId: acc, credit: "1.5" }] }).success).toBe(false);
    expect(postEntryInput.safeParse({ ...base, lines: [{ accountId: acc, debit: "-1" }, { accountId: acc, credit: "1" }] }).success).toBe(false);
    expect(postEntryInput.safeParse({ ...base, voucherType: "REVERSAL", lines: [{ accountId: acc, debit: "1" }, { accountId: acc, credit: "1" }] }).success).toBe(false);
  });
});

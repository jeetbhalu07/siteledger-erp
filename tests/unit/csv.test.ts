import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "@/lib/csv";

describe("CSV export formula guard", () => {
  it("neutralises cells that a spreadsheet would run as formulas", () => {
    for (const v of ["=1+1", "+cmd", "-2+3", "@SUM(A1)", "\tx", "\rx", '=HYPERLINK("http://x")']) {
      expect(csvCell(v).replace(/^"|"$/gu, "").startsWith("'"), v).toBe(true);
    }
  });
  it("keeps plain numbers, including negative amounts, as numbers", () => {
    expect(csvCell("-250.50")).toBe("-250.50");
    expect(csvCell("1000.00")).toBe("1000.00");
    expect(csvCell(12)).toBe("12");
  });
  it("quotes commas, quotes and line breaks", () => {
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell("line\nbreak")).toBe('"line\nbreak"');
  });
  it("starts with a BOM and uses CRLF rows", () => {
    const out = toCsv([["a", "b"], [null, "ગુજરાતી"]]);
    expect(out.startsWith("﻿")).toBe(true);
    expect(out).toContain("\r\n");
    expect(out).toContain("ગુજરાતી");
  });
});

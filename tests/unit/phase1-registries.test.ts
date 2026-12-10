import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { parseCsv, readXlsx } from "@/modules/imports/parse";
import { autoMapping, fingerprint, normalizeAmount, normalizeDate, templateCsv } from "@/modules/imports/spec";
import { INTENTS, intentPayloads } from "@/modules/vouchers/intents";
import { POLICIES } from "@/modules/setup/policy-registry";

describe("CSV parser", () => {
  it("handles quotes, escaped quotes, CRLF, BOM and blank lines", () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n\r\n1,\n')).toEqual([["a", "b"], ["x, y", 'say "hi"'], ["1", ""]]);
  });
});

describe("XLSX reader", () => {
  it("reads shared strings, inline strings and numbers from the first sheet", () => {
    const sheet = `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>debit</t></is></c></row>` +
      `<row r="2"><c r="A2" t="s"><v>1</v></c><c r="C2"><v>125.5</v></c></row></sheetData></worksheet>`;
    const shared = `<sst><si><t>account_code</t></si><si><t>1101 &amp; co</t></si></sst>`;
    const bytes = zipSync({ "xl/worksheets/sheet1.xml": strToU8(sheet), "xl/sharedStrings.xml": strToU8(shared) });
    expect(readXlsx(bytes)).toEqual([["account_code", "debit"], ["1101 & co", "", "125.5"]]);
  });
  it("refuses a zip without a worksheet", () => {
    expect(() => readXlsx(zipSync({ "other.xml": strToU8("<x/>") }))).toThrow();
  });
});

describe("import normalisation", () => {
  it("normalises amounts (Indian grouping, ₹) and rejects negatives / >2 decimals", () => {
    expect(normalizeAmount("₹1,25,000.5")).toEqual({ ok: true, value: "125000.50" });
    expect(normalizeAmount("")).toEqual({ ok: true, value: null });
    expect(normalizeAmount("0.00")).toEqual({ ok: true, value: null });
    expect(normalizeAmount("-5")).toEqual({ ok: false });
    expect(normalizeAmount("1.234")).toEqual({ ok: false });
  });
  it("normalises dates to yyyy-mm-dd", () => {
    expect(normalizeDate("5/4/2026")).toBe("2026-04-05");
    expect(normalizeDate("2026-04-05")).toBe("2026-04-05");
    expect(normalizeDate("45000")).toBeNull();
  });
  it("maps headers by alias (en and gu) and fingerprints ignore narration and case", () => {
    expect(autoMapping("OPENING_BALANCES", ["ખાતા કોડ", "Dr", "Cr"])).toMatchObject({ account_code: 0, debit: 1, credit: 2, site_code: null });
    const a = fingerprint("OPENING_BALANCES", { account_code: "a1", debit: "1.00", credit: null, site_code: null, narration: "x" });
    const b = fingerprint("OPENING_BALANCES", { account_code: "A1", debit: "1.00", credit: null, site_code: null, narration: "y" });
    expect(a).toBe(b);
    expect(templateCsv("OPENING_BALANCES")).toContain("EXAMPLE-DELETE-ME");
  });
});

describe("intent and policy registries", () => {
  it("every intent has a payload schema; P&L effect is fixed per intent", () => {
    expect(Object.keys(intentPayloads).sort()).toEqual(Object.keys(INTENTS).sort());
    expect(INTENTS.TRANSFER.affectsPnl).toBe(false);
    expect(INTENTS.OWNER_CAPITAL_IN.affectsPnl).toBe(false);
    expect(INTENTS.OWNER_PAID_EXPENSE.gates).toEqual(["G1", "G3"]);
  });
  it("no policy suggests a legal form or GST status", () => {
    expect(POLICIES["tax.gst.registration"].suggestion).toBeUndefined();
    expect(Object.keys(POLICIES)).not.toContain("legal.structure");
  });
});

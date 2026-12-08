import { describe, expect, it } from "vitest";
import { formatINR, groupIndian, money, parseMoney, roundMoney } from "@/lib/money";
import { financialYearOf, formatBusinessDate, formatDateTime, fyQuarterOf, istDateString } from "@/lib/dates";
import { emailSchema, indianMobileSchema, passwordSchema } from "@/lib/validation";
import { sniffMime } from "@/server/files/sniff";

describe("money", () => {
  it("groups digits the Indian way", () => {
    expect(groupIndian("1")).toBe("1");
    expect(groupIndian("1000")).toBe("1,000");
    expect(groupIndian("100000")).toBe("1,00,000");
    expect(groupIndian("12345678")).toBe("1,23,45,678");
  });

  it("formats INR exactly, without floating point", () => {
    expect(formatINR("1234567.5")).toBe("₹12,34,567.50");
    expect(formatINR(money("-1").div(200))).toBe("-₹0.01");
    expect(formatINR("0.1").toString()).toBe("₹0.10");
    expect(formatINR("100", { symbol: false, decimals: 0 })).toBe("100");
    expect(formatINR("1500", { gujaratiDigits: true })).toBe("₹૧,૫૦૦.૦૦");
  });

  it("adds decimals exactly and rounds half up to paise", () => {
    expect(money("0.1").plus(money("0.2")).toString()).toBe("0.3");
    expect(roundMoney(money("4.69").div(2)).toString()).toBe("2.35");
    expect(roundMoney(money("-4.69").div(2)).toString()).toBe("-2.35");
    expect(() => money("2.345")).toThrow();
  });

  it("rejects malformed amounts", () => {
    expect(() => parseMoney("1e5")).toThrow();
    expect(() => parseMoney("abc")).toThrow();
    expect(() => parseMoney("1.234")).toThrow();
    expect(parseMoney("1,00,000.50").toString()).toBe("100000.5");
  });
});

describe("dates (Asia/Kolkata, FY April–March)", () => {
  it("uses the IST calendar day", () => {
    expect(istDateString(new Date("2026-03-31T18:29:59Z"))).toBe("2026-03-31");
    expect(istDateString(new Date("2026-03-31T18:30:00Z"))).toBe("2026-04-01");
  });

  it("derives the financial year and quarter", () => {
    expect(financialYearOf("2026-03-31")).toMatchObject({ label: "2025-26", start: "2025-04-01", end: "2026-03-31" });
    expect(financialYearOf("2026-04-01")).toMatchObject({ label: "2026-27", startYear: 2026 });
    expect(fyQuarterOf("2026-04-15")).toBe(1);
    expect(fyQuarterOf("2027-01-10")).toBe(4);
  });

  it("formats dd-MM-yyyy", () => {
    expect(formatBusinessDate("2026-12-08")).toBe("08-12-2026");
    expect(formatDateTime(new Date("2026-12-08T06:39:59Z"))).toBe("08-12-2026 12:09");
  });
});

describe("validation", () => {
  it("normalizes email and validates Indian mobiles", () => {
    expect(emailSchema.parse("  Admin@Example.TEST ")).toBe("admin@example.test");
    expect(indianMobileSchema.safeParse("9876543210").success).toBe(true);
    expect(indianMobileSchema.safeParse("+919876543210").success).toBe(true);
    expect(indianMobileSchema.safeParse("5876543210").success).toBe(false);
  });

  it("enforces password rules", () => {
    expect(passwordSchema.safeParse("short").success).toBe(false);
    expect(passwordSchema.safeParse("aaaaaaaaaaaa").success).toBe(false);
    expect(passwordSchema.safeParse("site ledger 2026").success).toBe(true);
  });
});

describe("file type sniffing", () => {
  it("recognises real file signatures only", () => {
    expect(sniffMime(Buffer.from("89504e470d0a1a0a0000", "hex"))).toBe("image/png");
    expect(sniffMime(Buffer.from("ffd8ffe000104a464946", "hex"))).toBe("image/jpeg");
    expect(sniffMime(Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBPVP8 ")]))).toBe("image/webp");
    expect(sniffMime(Buffer.from("%PDF-1.7"))).toBe("application/pdf");
    expect(sniffMime(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
    expect(sniffMime(Buffer.from("MZ\x90\x00"))).toBeNull();
  });
});

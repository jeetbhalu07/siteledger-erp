import { describe, expect, it } from "vitest";
import { allowedNextStatuses, canMoveSite, statusNeedsReason, SITE_STATUSES } from "@/modules/sites/lifecycle";
import { changeOrderSchema, siteSchema } from "@/modules/sites/schemas";
import { maskAccount, maskPan, partyNameKey, partySchema } from "@/modules/parties/schemas";
import { segmentLabel } from "@/config/breadcrumbs";

describe("site lifecycle", () => {
  it("never reaches CLOSED (financial closure is Phase 7)", () => {
    for (const s of SITE_STATUSES) expect(allowedNextStatuses(s)).not.toContain("CLOSED");
    expect(allowedNextStatuses("CLOSED")).toEqual([]);
  });
  it("allows the normal path and reopening, not skipping", () => {
    expect(canMoveSite("UPCOMING", "ACTIVE")).toBe(true);
    expect(canMoveSite("UPCOMING", "COMPLETED")).toBe(false);
    expect(canMoveSite("ACTIVE", "COMPLETED")).toBe(true);
    expect(canMoveSite("COMPLETED", "ACTIVE")).toBe(true);
    expect(canMoveSite("COMPLETED", "UPCOMING")).toBe(false);
  });
  it("pausing and reopening need a reason", () => {
    expect(statusNeedsReason("ACTIVE", "ON_HOLD")).toBe(true);
    expect(statusNeedsReason("COMPLETED", "ACTIVE")).toBe(true);
    expect(statusNeedsReason("UPCOMING", "ACTIVE")).toBe(false);
  });
});

describe("site form schema", () => {
  const base = { code: "s-01", name: "Tower" };
  it("upper-cases the code and keeps money as a string", () => {
    const r = siteSchema.parse({ ...base, contractAmount: "1250000.50" });
    expect(r.code).toBe("S-01");
    expect(r.contractAmount).toBe("1250000.50");
  });
  it("rejects bad percentages, coordinates and date order", () => {
    expect(siteSchema.safeParse({ ...base, retentionPct: "101" }).success).toBe(false);
    expect(siteSchema.safeParse({ ...base, retentionPct: "5.5" }).success).toBe(true);
    expect(siteSchema.safeParse({ ...base, latitude: "91", longitude: "72.8" }).success).toBe(false);
    expect(siteSchema.safeParse({ ...base, latitude: "21.170240", longitude: "72.831062" }).success).toBe(true);
    expect(siteSchema.safeParse({ ...base, latitude: "21.1", longitude: "" }).success).toBe(false);
    expect(siteSchema.safeParse({ ...base, startDate: "2026-05-01", expectedEndDate: "2026-04-01" }).success).toBe(false);
    expect(siteSchema.safeParse({ ...base, contractAmount: "12.345" }).success).toBe(false);
  });
  it("change orders need a non-zero amount", () => {
    expect(changeOrderSchema.safeParse({ siteId: "01a25ed3-a92b-77c8-a3fc-fe416feb5a26", number: "1", description: "Extra", amount: "0" }).success).toBe(false);
  });
});

describe("parties", () => {
  it("normalises names for the duplicate check", () => {
    expect(partyNameKey("M/s. Shree Ganesh  Hardware")).toBe(partyNameKey("ganesh hardware"));
    expect(partyNameKey("શ્રી ગણેશ")).not.toBe("");
  });
  it("masks PAN and account numbers", () => {
    expect(maskPan("ABCDE1234F")).toBe("ABXXXXX34F");
    expect(maskAccount("001234567890")).toBe("XXXX7890");
  });
  it("needs at least one type and an IFSC with an account number", () => {
    expect(partySchema.safeParse({ name: "Raj Traders", kinds: [] }).success).toBe(false);
    expect(partySchema.safeParse({ name: "Raj Traders", kinds: ["SUPPLIER"], bankAccountNo: "123456789" }).success).toBe(false);
    expect(partySchema.safeParse({ name: "Raj Traders", kinds: ["SUPPLIER", "CLIENT"] }).success).toBe(true);
    // Later-phase kinds are not offered on Phase 2 screens.
    expect(partySchema.safeParse({ name: "Raj Traders", kinds: ["LENDER"] }).success).toBe(false);
  });
});

describe("breadcrumbs for Phase 2 pages", () => {
  const t = ((k: string) => k) as never;
  it("labels new and edit pages", () => {
    expect(segmentLabel(t, "sites", undefined)).toBe("nav.sites");
    expect(segmentLabel(t, "new", "sites")).toBe("sites.new");
    expect(segmentLabel(t, "edit", "x", "sites")).toBe("sites.edit");
    expect(segmentLabel(t, "new", "parties")).toBe("parties.new");
  });
});

import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import { segmentLabel } from "@/config/breadcrumbs";

const t = ((key: string) => key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], en) ?? `MISSING:${key}`) as never;
const crumbs = (path: string) => {
  const s = path.split("/").filter(Boolean);
  return s.map((seg, i) => segmentLabel(t, seg, s[i - 1], s[i - 2]));
};

describe("breadcrumb labels", () => {
  it("names Phase 1 pages and never calls them user details", () => {
    expect(crumbs("/reports/trial-balance")).toEqual(["Reports", "Trial balance"]);
    expect(crumbs("/reports/cash-book")).toEqual(["Reports", "Cash book"]);
    expect(crumbs("/reports/periods")[1]).toBe(en.reports.report_periods);
    expect(crumbs("/entries/new")).toEqual(["Entries", "New entry"]);
    expect(crumbs("/entries/0190f0e2-0000-7000-8000-000000000000/edit")).toEqual(["Entries", "Details", "Change draft"]);
    expect(crumbs("/accounts/0190f0e2-0000-7000-8000-000000000000")).toEqual(["Accounts", "Details"]);
    expect(crumbs("/imports/manual")).toEqual(["Old records", "Type in records"]);
    for (const p of ["/entries/x", "/accounts/x", "/imports/x", "/reports/trial-balance", "/money"]) {
      expect(crumbs(p).join(" ")).not.toMatch(/User details|MISSING/u);
    }
  });
  it("keeps Phase 0 labels", () => {
    expect(crumbs("/settings/users/abc")).toEqual(["Settings", "Users", "User details"]);
    expect(crumbs("/settings/audit")).toEqual(["Settings", "Audit log"]);
  });
});

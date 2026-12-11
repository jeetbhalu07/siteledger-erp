/** Phase 2 Package 4: shared schemas and the money-account visibility rules (ADR-0037, ADR-0040). Synthetic values. */
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Permission } from "@/server/authz/permissions";
import { canSeeMoneyAccount, canUseMoneyAccount, seesAllMoneyAccounts, visibleMoneyAccountWhere } from "@/modules/cash/access";
import { dayCloseSchema, reopenDayCloseSchema } from "@/modules/cash/schemas";
import { SYSTEM_ROLES } from "@/server/authz/system-roles";

const who = (allSites: boolean, perms: Permission[], membershipId = randomUUID()) => ({ allSites, membershipId, permissions: new Set(perms) });
const base = { accountId: randomUUID(), date: "2026-12-02", counted: "7999.50", fingerprint: "3|10000.00|2000.50", explanation: null, notes: null };

describe("day-end cash count schema", () => {
  it("takes exact two-decimal amounts as strings and refuses negatives, extra decimals and numbers", () => {
    expect(dayCloseSchema.parse(base)).toMatchObject({ counted: "7999.50", attachmentIds: [] });
    expect(dayCloseSchema.safeParse({ ...base, counted: "0" }).success).toBe(true);
    for (const counted of ["-1", "10.555", "abc", "", 12]) expect(dayCloseSchema.safeParse({ ...base, counted }).success, String(counted)).toBe(false);
    expect(dayCloseSchema.safeParse({ ...base, date: "02-12-2026" }).success).toBe(false);
    expect(dayCloseSchema.safeParse({ ...base, attachmentIds: Array.from({ length: 11 }, () => randomUUID()) }).success).toBe(false);
    expect(dayCloseSchema.parse({ ...base, explanation: "  " }).explanation).toBeNull();
  });

  it("reopening needs a reason of at least three characters", () => {
    expect(reopenDayCloseSchema.safeParse({ id: randomUUID(), reason: "ab" }).success).toBe(false);
    expect(reopenDayCloseSchema.safeParse({ id: randomUUID(), reason: "Recount" }).success).toBe(true);
  });
});

describe("who sees and uses which cash", () => {
  const office = { custodianMembershipId: null };
  it("finance readers on every site see every cash and bank account", () => {
    const owner = who(true, ["reports.finance.read"]);
    expect(seesAllMoneyAccounts(owner)).toBe(true);
    expect(visibleMoneyAccountWhere(owner)).toEqual({});
    expect(canSeeMoneyAccount(owner, { custodianMembershipId: randomUUID() })).toBe(true);
  });

  it("everyone else sees only the cash they hold", () => {
    const sup = who(false, ["rojmel.read", "cash.close"]);
    expect(visibleMoneyAccountWhere(sup)).toEqual({ custodianMembershipId: sup.membershipId });
    expect(canSeeMoneyAccount(sup, { custodianMembershipId: sup.membershipId })).toBe(true);
    expect(canSeeMoneyAccount(sup, { custodianMembershipId: randomUUID() })).toBe(false);
    expect(canSeeMoneyAccount(sup, office)).toBe(false);
    // All sites without finance read is not enough to see every account.
    expect(seesAllMoneyAccounts(who(true, ["rojmel.read"]))).toBe(false);
  });

  it("a supervisor cash account is used only by its holder or someone on every site; office accounts as before", () => {
    const sup = who(false, []);
    expect(canUseMoneyAccount(sup, office)).toBe(true);
    expect(canUseMoneyAccount(sup, { custodianMembershipId: sup.membershipId })).toBe(true);
    expect(canUseMoneyAccount(sup, { custodianMembershipId: randomUUID() })).toBe(false);
    expect(canUseMoneyAccount(who(true, []), { custodianMembershipId: randomUUID() })).toBe(true);
  });

  it("system roles: supervisors count but do not review; read-only and data entry do neither", () => {
    const perms = (key: string) => new Set(SYSTEM_ROLES.find((r) => r.key === key)!.permissions);
    expect(perms("site_supervisor").has("cash.close")).toBe(true);
    expect(perms("site_supervisor").has("cash.close.review")).toBe(false);
    expect(perms("accountant").has("cash.close.review")).toBe(true);
    for (const k of ["read_only", "data_entry"]) {
      expect(perms(k).has("cash.close")).toBe(false);
      expect(perms(k).has("cash.close.review")).toBe(false);
    }
  });
});

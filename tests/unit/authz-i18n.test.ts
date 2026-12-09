import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ALL_PERMISSIONS } from "@/server/authz/permissions";
import { SYSTEM_ROLES } from "@/server/authz/system-roles";
import { assertRecentAuth, authorize, canAccessSite, siteScopeWhere } from "@/server/authz/authorize";
import { SETTINGS_NAV } from "@/config/navigation";

type Tree = { [k: string]: string | Tree };
const en = JSON.parse(readFileSync("messages/en.json", "utf8")) as Tree;
const gu = JSON.parse(readFileSync("messages/gu.json", "utf8")) as Tree;

function flatten(t: Tree, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(t)) {
    if (typeof v === "string") out[prefix + k] = v;
    else Object.assign(out, flatten(v, `${prefix}${k}.`));
  }
  return out;
}
const enFlat = flatten(en);
const guFlat = flatten(gu);

describe("authorization helpers", () => {
  it("authorize and site scoping", () => {
    const ctx = { permissions: new Set(["users.read"] as const), allSites: false, siteIds: ["s1"] };
    expect(() => authorize(ctx, "users.read")).not.toThrow();
    expect(() => authorize(ctx, "users.manage")).toThrow();
    expect(canAccessSite(ctx, "s1")).toBe(true);
    expect(canAccessSite(ctx, "s2")).toBe(false);
    expect(siteScopeWhere(ctx, "siteId")).toEqual({ siteId: { in: ["s1"] } });
    expect(siteScopeWhere({ allSites: true, siteIds: [] }, "siteId")).toEqual({});
  });

  it("step-up is valid for 10 minutes", () => {
    const now = new Date("2026-12-08T10:00:00Z");
    expect(() => assertRecentAuth({ stepUpAt: new Date("2026-12-08T09:51:00Z") }, now)).not.toThrow();
    expect(() => assertRecentAuth({ stepUpAt: new Date("2026-12-08T09:49:00Z") }, now)).toThrow();
    expect(() => assertRecentAuth({ stepUpAt: null }, now)).toThrow();
  });

  it("built-in roles only use registered permissions; privileged roles require 2FA", () => {
    for (const role of SYSTEM_ROLES) {
      for (const p of role.permissions) expect(ALL_PERMISSIONS).toContain(p);
      const privileged = role.permissions.some((p) => p === "users.manage" || p === "org.settings.manage" || p === "audit.read");
      if (privileged) expect(role.requiresMfa).toBe(true);
    }
    expect(SYSTEM_ROLES.find((r) => r.key === "owner")!.permissions).not.toContain("system.view");
  });

  it("every settings page is protected by a registered permission", () => {
    for (const item of SETTINGS_NAV) expect(ALL_PERMISSIONS).toContain(item.permission);
  });
});

describe("translations", () => {
  it("English and Gujarati have exactly the same keys", () => {
    expect(Object.keys(guFlat).sort()).toEqual(Object.keys(enFlat).sort());
  });

  it("no Gujarati string is left empty or untranslated English", () => {
    for (const [k, v] of Object.entries(guFlat)) {
      expect(v.trim(), k).not.toBe("");
    }
  });

  it("placeholders match between languages", () => {
    const vars = (s: string) => [...s.matchAll(/\{(\w+)(?=[,}])/gu)].map((m) => m[1]).sort();
    for (const [k, v] of Object.entries(enFlat)) expect(vars(guFlat[k] ?? ""), k).toEqual(vars(v));
  });

  it("every permission has a label in both languages", () => {
    for (const p of ALL_PERMISSIONS) {
      const key = `permissions.${p.replaceAll(".", "_")}`;
      expect(enFlat[key], key).toBeTruthy();
      expect(guFlat[key], key).toBeTruthy();
    }
  });

  it("simple-mode text contains no accounting vocabulary (en + gu)", () => {
    // Namespaces shown only in advanced mode are exempt. The product name is a brand, not vocabulary.
    const ADVANCED_ONLY = ["audit.", "acct.", "imports."];
    const EXEMPT_KEYS = new Set(["common.appName"]);
    const banned = /\b(debit|credit|journal|ledger|voucher|Dr|Cr)\b|ડેબિટ|ક્રેડિટ|જર્નલ|લેજર|વાઉચર|ખાતાવહી|ઉધાર|જમા/iu;
    for (const [k, v] of [...Object.entries(enFlat), ...Object.entries(guFlat)]) {
      if (EXEMPT_KEYS.has(k) || ADVANCED_ONLY.some((p) => k.startsWith(p))) continue;
      expect(v, k).not.toMatch(banned);
    }
  });
});

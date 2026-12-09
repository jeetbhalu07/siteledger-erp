import type { Permission } from "@/server/authz/permissions";

/** Single source for sidebar, command palette, settings index and breadcrumbs. */
export type NavIcon = "home" | "building" | "briefcase" | "users" | "shield" | "scroll" | "activity" | "settings" | "lock";

export type NavItem = {
  href: string;
  label: "home" | "business" | "organization" | "users" | "roles" | "auditLog" | "system" | "settings" | "security";
  icon: NavIcon;
  permission?: Permission;
  advancedOnly?: boolean;
  description?: "businessDesc" | "organizationDesc" | "usersDesc" | "rolesDesc" | "auditDesc" | "systemDesc";
};

export const MAIN_NAV: NavItem[] = [{ href: "/", label: "home", icon: "home" }];

export const SETTINGS_NAV: NavItem[] = [
  { href: "/settings/business", label: "business", icon: "briefcase", permission: "business.setup", description: "businessDesc" },
  { href: "/settings/organization", label: "organization", icon: "building", permission: "org.settings.manage", description: "organizationDesc" },
  { href: "/settings/users", label: "users", icon: "users", permission: "users.read", description: "usersDesc" },
  { href: "/settings/roles", label: "roles", icon: "shield", permission: "roles.read", description: "rolesDesc" },
  { href: "/settings/audit", label: "auditLog", icon: "scroll", permission: "audit.read", advancedOnly: true, description: "auditDesc" },
  { href: "/settings/system", label: "system", icon: "activity", permission: "system.view", description: "systemDesc" },
];

export const ACCOUNT_NAV: NavItem[] = [{ href: "/account/security", label: "security", icon: "lock" }];

export function visibleNav(items: NavItem[], perms: ReadonlySet<string>, mode: "simple" | "advanced"): NavItem[] {
  return items.filter((i) => (!i.permission || perms.has(i.permission)) && (!i.advancedOnly || mode === "advanced"));
}

/** Breadcrumb labels for known path segments (others render as "details"). */
export const SEGMENT_LABELS: Record<string, NavItem["label"] | "account"> = {
  settings: "settings",
  organization: "organization",
  business: "business",
  users: "users",
  roles: "roles",
  audit: "auditLog",
  system: "system",
  account: "account",
  security: "security",
};

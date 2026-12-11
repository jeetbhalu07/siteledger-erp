import type { Permission } from "@/server/authz/permissions";

/** Single source for sidebar, command palette, settings index and breadcrumbs. */
export type NavIcon =
  | "home" | "building" | "briefcase" | "users" | "shield" | "scroll" | "activity" | "settings" | "lock"
  | "receipt" | "wallet" | "list" | "chart" | "calendar" | "upload" | "hardhat" | "contact" | "tags" | "approve" | "repeat" | "book";

export type NavItem = {
  href: string;
  label:
    | "home" | "business" | "organization" | "users" | "roles" | "auditLog" | "system" | "settings" | "security"
    | "entries" | "money" | "accounts" | "reports" | "periods" | "imports" | "sites" | "parties" | "categories"
    | "approvals" | "recurring" | "approvalRules" | "rojmel";
  icon: NavIcon;
  permission?: Permission;
  advancedOnly?: boolean;
  description?: "businessDesc" | "organizationDesc" | "usersDesc" | "rolesDesc" | "auditDesc" | "systemDesc" | "categoriesDesc" | "approvalRulesDesc";
};

export const MAIN_NAV: NavItem[] = [
  { href: "/", label: "home", icon: "home" },
  { href: "/sites", label: "sites", icon: "hardhat", permission: "site.read" },
  { href: "/rojmel", label: "rojmel", icon: "book", permission: "rojmel.read" },
  { href: "/entries", label: "entries", icon: "receipt", permission: "voucher.read" },
  { href: "/approvals", label: "approvals", icon: "approve", permission: "voucher.approve" },
  { href: "/entries/recurring", label: "recurring", icon: "repeat", permission: "recurring.manage" },
  { href: "/parties", label: "parties", icon: "contact", permission: "party.read" },
  { href: "/money", label: "money", icon: "wallet", permission: "reports.finance.read" },
  { href: "/reports", label: "reports", icon: "chart", permission: "reports.finance.read" },
  { href: "/accounts", label: "accounts", icon: "list", permission: "coa.read" },
  { href: "/periods", label: "periods", icon: "calendar", permission: "period.manage" },
  { href: "/imports", label: "imports", icon: "upload", permission: "import.run", advancedOnly: true },
];

export const SETTINGS_NAV: NavItem[] = [
  { href: "/settings/business", label: "business", icon: "briefcase", permission: "business.setup", description: "businessDesc" },
  { href: "/settings/categories", label: "categories", icon: "tags", permission: "category.manage", description: "categoriesDesc" },
  { href: "/settings/approvals", label: "approvalRules", icon: "approve", permission: "approval.rules.manage", description: "approvalRulesDesc" },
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
  categories: "categories",
  organization: "organization",
  business: "business",
  users: "users",
  roles: "roles",
  audit: "auditLog",
  system: "system",
  account: "account",
  security: "security",
  entries: "entries",
  money: "money",
  accounts: "accounts",
  reports: "reports",
  periods: "periods",
  imports: "imports",
  sites: "sites",
  parties: "parties",
  approvals: "approvals",
  recurring: "recurring",
  rojmel: "rojmel",
};

/**
 * Permission registry. Permissions are code-defined capabilities (`module.action`);
 * which roles hold them is organization data (role_permission rows).
 * Add new permissions here as modules are built — never check a permission string
 * that is not registered.
 */
export const PERMISSIONS = {
  "users.read": { group: "users" },
  "users.manage": { group: "users" },
  "roles.read": { group: "users" },
  "org.settings.manage": { group: "organization" },
  "audit.read": { group: "audit" },
  "system.view": { group: "system" },
  "files.upload": { group: "files" },
  "files.read": { group: "files" },
  "ui.advanced": { group: "interface" },
  "business.setup": { group: "accounting" },
  "accounting.policy.manage": { group: "accounting" },
  "coa.read": { group: "accounting" },
  "coa.manage": { group: "accounting" },
  "cashbank.manage": { group: "accounting" },
  "voucher.read": { group: "accounting" },
  "voucher.create": { group: "accounting" },
  "voucher.approve": { group: "accounting" },
  "voucher.post": { group: "accounting" },
  "voucher.reverse": { group: "accounting" },
  "period.manage": { group: "accounting" },
  "import.run": { group: "accounting" },
  "import.approve": { group: "accounting" },
  "reports.finance.read": { group: "accounting" },
  "site.read": { group: "sites" },
  "site.create": { group: "sites" },
  "site.manage": { group: "sites" },
  "site.progress": { group: "sites" },
  "party.read": { group: "parties" },
  "party.manage": { group: "parties" },
  "category.manage": { group: "categories" },
  "category.approve": { group: "categories" },
  "budget.read": { group: "budgets" },
  "budget.manage": { group: "budgets" },
  "budget.approve": { group: "budgets" },
  "approval.rules.manage": { group: "accounting" },
  "recurring.manage": { group: "accounting" },
  "rojmel.read": { group: "cash" },
  "cash.close": { group: "cash" },
  "cash.close.review": { group: "cash" },
} as const satisfies Record<string, { group: string }>;

export type Permission = keyof typeof PERMISSIONS;

export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export function isPermission(value: string): value is Permission {
  return Object.hasOwn(PERMISSIONS, value);
}

import type { AccountClass } from "@/generated/prisma/enums";

/**
 * Account groups (brief §7). A group fixes the account class and how the group behaves in simple-mode forms.
 * Not every group is used by every business; templates mark optional accounts.
 */
export const ACCOUNT_GROUPS = {
  cash: { cls: "ASSET", moneyAccount: true },
  bank: { cls: "ASSET", moneyAccount: true },
  receivable: { cls: "ASSET" },
  material_inventory: { cls: "ASSET" },
  work_in_progress: { cls: "ASSET" },
  fixed_assets: { cls: "ASSET" },
  labour_advances: { cls: "ASSET" },
  supplier_advances: { cls: "ASSET" },
  tax_assets: { cls: "ASSET" },
  other_assets: { cls: "ASSET" },
  payable: { cls: "LIABILITY" },
  client_advances: { cls: "LIABILITY" },
  tax_liabilities: { cls: "LIABILITY" },
  loans: { cls: "LIABILITY" },
  other_liabilities: { cls: "LIABILITY" },
  owner_funding: { cls: "EQUITY", ownerFunding: true },
  owner_funding_liability: { cls: "LIABILITY", ownerFunding: true },
  construction_revenue: { cls: "INCOME" },
  other_income: { cls: "INCOME" },
  direct_site_expense: { cls: "EXPENSE" },
  labour_expense: { cls: "EXPENSE" },
  machinery_expense: { cls: "EXPENSE" },
  transport_expense: { cls: "EXPENSE" },
  admin_overhead: { cls: "EXPENSE" },
} as const satisfies Record<string, { cls: AccountClass; moneyAccount?: boolean; ownerFunding?: boolean }>;

export type AccountGroupKey = keyof typeof ACCOUNT_GROUPS;
export const ACCOUNT_GROUP_KEYS = Object.keys(ACCOUNT_GROUPS) as AccountGroupKey[];

export function isGroupKey(v: string): v is AccountGroupKey {
  return Object.hasOwn(ACCOUNT_GROUPS, v);
}
export function groupClass(key: AccountGroupKey): AccountClass {
  return ACCOUNT_GROUPS[key].cls;
}
export function isMoneyGroup(key: string): boolean {
  return isGroupKey(key) && "moneyAccount" in ACCOUNT_GROUPS[key];
}
export function isOwnerFundingGroup(key: string): boolean {
  return isGroupKey(key) && "ownerFunding" in ACCOUNT_GROUPS[key];
}

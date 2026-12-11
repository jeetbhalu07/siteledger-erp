import { ALL_PERMISSIONS, type Permission } from "./permissions";

/**
 * System role templates, copied into each organization when it is created.
 * `requiresMfa` forces two-factor enrolment for members holding the role.
 * Organizations may later add custom roles; system roles cannot be deleted.
 */
export type SystemRoleTemplate = {
  key: string;
  name: string;
  nameGu: string;
  requiresMfa: boolean;
  allSites: boolean;
  permissions: readonly Permission[];
};

/** Phase 1 ledger permissions of the Accountant: daily accounting, not business decisions or import approval. */
const ACCOUNTANT_LEDGER: readonly Permission[] = [
  "coa.read", "coa.manage", "cashbank.manage", "voucher.read", "voucher.create", "voucher.approve", "voucher.post",
  "voucher.reverse", "period.manage", "import.run", "reports.finance.read",
];

export const SYSTEM_ROLES: readonly SystemRoleTemplate[] = [
  { key: "super_admin", name: "Super Admin", nameGu: "સુપર એડમિન", requiresMfa: true, allSites: true, permissions: ALL_PERMISSIONS },
  {
    key: "owner", name: "Business Owner", nameGu: "વ્યવસાય માલિક", requiresMfa: true, allSites: true,
    permissions: ALL_PERMISSIONS.filter((p) => p !== "system.view"),
  },
  {
    key: "accountant", name: "Accountant", nameGu: "એકાઉન્ટન્ટ", requiresMfa: true, allSites: true,
    permissions: ["users.read", "roles.read", "audit.read", "files.upload", "files.read", "ui.advanced", ...ACCOUNTANT_LEDGER, "site.read", "party.read", "party.manage", "category.manage", "budget.read", "budget.manage", "recurring.manage", "rojmel.read", "cash.close", "cash.close.review"],
  },
  { key: "site_supervisor", name: "Site Supervisor", nameGu: "સાઇટ સુપરવાઇઝર", requiresMfa: false, allSites: false, permissions: ["files.upload", "files.read", "site.read", "site.progress", "party.read", "voucher.read", "voucher.create", "rojmel.read", "cash.close"] },
  { key: "data_entry", name: "Data Entry Operator", nameGu: "ડેટા એન્ટ્રી ઓપરેટર", requiresMfa: false, allSites: false, permissions: ["files.upload", "files.read", "voucher.read", "voucher.create", "site.read", "party.read", "party.manage"] },
  { key: "read_only", name: "Read-only User", nameGu: "ફક્ત જોવા માટે", requiresMfa: false, allSites: false, permissions: ["files.read", "site.read", "party.read"] },
];

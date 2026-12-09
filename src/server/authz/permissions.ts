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
} as const satisfies Record<string, { group: string }>;

export type Permission = keyof typeof PERMISSIONS;

export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export function isPermission(value: string): value is Permission {
  return Object.hasOwn(PERMISSIONS, value);
}

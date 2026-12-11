import type { NavItem } from "@/config/navigation";

export type QuickAction = { key: "addUser" | "moneyIn" | "moneyOut" | "transfer"; href: string };

export type ShellData = {
  user: { id: string; name: string; email: string; totpEnabled: boolean };
  org: { id: string; name: string };
  orgs: { id: string; name: string }[];
  main: NavItem[];
  settings: NavItem[];
  account: NavItem[];
  mode: "simple" | "advanced";
  canAdvanced: boolean;
  canSearchPeople: boolean;
  quickActions: QuickAction[];
  /** Offline entry queue (Package 5): shown to people who can create entries. */
  offlineQueue: boolean;
};

export function isActivePath(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

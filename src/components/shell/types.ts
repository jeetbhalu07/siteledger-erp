import type { NavItem } from "@/config/navigation";

export type QuickAction = { key: "addUser" | "moneyIn" | "moneyOut" | "transfer"; href: string };

export type ShellData = {
  user: { name: string; email: string; totpEnabled: boolean };
  org: { id: string; name: string };
  orgs: { id: string; name: string }[];
  main: NavItem[];
  settings: NavItem[];
  account: NavItem[];
  mode: "simple" | "advanced";
  canAdvanced: boolean;
  canSearchPeople: boolean;
  quickActions: QuickAction[];
};

export function isActivePath(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

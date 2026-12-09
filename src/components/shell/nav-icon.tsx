import { Activity, Briefcase, Building2, Home, Lock, ScrollText, Settings, ShieldCheck, Users, type LucideIcon } from "lucide-react";
import type { NavIcon } from "@/config/navigation";

export const NAV_ICONS: Record<NavIcon, LucideIcon> = {
  home: Home,
  building: Building2,
  briefcase: Briefcase,
  users: Users,
  shield: ShieldCheck,
  scroll: ScrollText,
  activity: Activity,
  settings: Settings,
  lock: Lock,
};

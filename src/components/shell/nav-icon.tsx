import { Activity, BarChart3, BookOpenText, CalendarClock, CheckCheck, Briefcase, Building2, CalendarRange, Contact, HardHat, Home, ListTree, Lock, ReceiptText, ScrollText, Settings, ShieldCheck, Tags, Upload, Users, Wallet, type LucideIcon } from "lucide-react";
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
  receipt: ReceiptText,
  wallet: Wallet,
  list: ListTree,
  chart: BarChart3,
  calendar: CalendarRange,
  upload: Upload,
  hardhat: HardHat,
  contact: Contact,
  tags: Tags,
  approve: CheckCheck,
  repeat: CalendarClock,
  book: BookOpenText,
};

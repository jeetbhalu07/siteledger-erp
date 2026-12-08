"use client";

import { useTranslations } from "next-intl";
import { ChevronsUpDown, Check } from "lucide-react";
import { useTransition } from "react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import type { NavItem } from "@/config/navigation";
import { BrandMark } from "@/components/app/brand";
import { switchOrganizationAction } from "@/features/account/actions";
import { NAV_ICONS } from "./nav-icon";
import { isActivePath, type ShellData } from "./types";

function NavGroup({ label, items }: { label?: string; items: NavItem[] }) {
  const t = useTranslations("nav");
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  if (!items.length) return null;
  return (
    <SidebarGroup>
      {label ? <SidebarGroupLabel>{label}</SidebarGroupLabel> : null}
      <SidebarGroupContent>
        <SidebarMenu>
          {items.map((item) => {
            const Icon = NAV_ICONS[item.icon];
            return (
              <SidebarMenuItem key={item.href}>
                <SidebarMenuButton asChild isActive={isActivePath(pathname, item.href)} tooltip={t(item.label)}>
                  <Link href={item.href} onClick={() => setOpenMobile(false)}>
                    <Icon />
                    <span>{t(item.label)}</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            );
          })}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

function OrgSwitcher({ data }: { data: ShellData }) {
  const t = useTranslations();
  const router = useRouter();
  const [pending, start] = useTransition();
  const header = (
    <>
      <BrandMark />
      <div className="grid flex-1 text-left leading-tight">
        <span className="truncate text-sm font-semibold">{t("common.appName")}</span>
        <span className="truncate text-xs text-muted-foreground">{data.org.name}</span>
      </div>
    </>
  );
  if (data.orgs.length < 2) {
    return (
      <SidebarMenuButton size="lg" asChild>
        <Link href="/">{header}</Link>
      </SidebarMenuButton>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SidebarMenuButton size="lg" disabled={pending} aria-label={t("nav.switchOrganization")}>
          {header}
          <ChevronsUpDown className="ml-auto" />
        </SidebarMenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>{t("nav.switchOrganization")}</DropdownMenuLabel>
        {data.orgs.map((o) => (
          <DropdownMenuItem
            key={o.id}
            onSelect={() =>
              o.id !== data.org.id &&
              start(async () => {
                const r = await switchOrganizationAction({ orgId: o.id });
                if (r.ok) {
                  router.push("/");
                  router.refresh();
                }
              })
            }
          >
            <span className="truncate">{o.name}</span>
            {o.id === data.org.id ? <Check className="ml-auto" /> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AppSidebar({ data }: { data: ShellData }) {
  const t = useTranslations("nav");
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <OrgSwitcher data={data} />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <NavGroup items={data.main} />
        <NavGroup label={t("settings")} items={data.settings} />
      </SidebarContent>
      <SidebarFooter>
        <NavGroup label={t("account")} items={data.account} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

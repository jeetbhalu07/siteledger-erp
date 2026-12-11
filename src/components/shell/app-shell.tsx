"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Home, Menu, Plus, Search } from "lucide-react";
import { SidebarInset, SidebarProvider, SidebarTrigger, useSidebar } from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { Kbd } from "./kbd";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { StepUpProvider } from "@/components/app/step-up";
import { OfflineProvider } from "@/components/offline/offline-provider";
import { OfflineStatus } from "@/components/offline/offline-status";
import { AppSidebar } from "./app-sidebar";
import { Breadcrumbs } from "./breadcrumbs";
import { CommandPalette } from "./command-palette";
import { QUICK_ACTION_ICONS, QuickActionsSheet, useQuickActionLabels } from "./quick-actions";
import { UserMenu } from "./user-menu";
import { isActivePath, type ShellData } from "./types";
import { cn } from "@/lib/utils";

function BottomNav({ onSearch, onAdd }: { onSearch: () => void; onAdd: () => void }) {
  const t = useTranslations("nav");
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  const item = "flex flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium text-muted-foreground outline-none focus-visible:text-foreground";
  return (
    <nav
      aria-label={t("menu")}
      className="fixed inset-x-0 bottom-0 z-40 flex border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-[backdrop-filter]:bg-background/80 md:hidden"
    >
      <Link href="/" className={cn(item, isActivePath(pathname, "/") && "text-primary")}>
        <Home className="size-5" aria-hidden />
        {t("home")}
      </Link>
      <button type="button" className={item} onClick={onSearch}>
        <Search className="size-5" aria-hidden />
        {t("searchShortcut")}
      </button>
      <button type="button" className={item} onClick={onAdd}>
        <span className="flex size-9 -translate-y-1 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm">
          <Plus className="size-5" aria-hidden />
        </span>
        <span className="-mt-1">{t("add")}</span>
      </button>
      <button type="button" className={item} onClick={() => setOpenMobile(true)}>
        <Menu className="size-5" aria-hidden />
        {t("more")}
      </button>
    </nav>
  );
}

function DesktopQuickAdd({ data }: { data: ShellData }) {
  const t = useTranslations("nav");
  const label = useQuickActionLabels();
  const router = useRouter();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" className="hidden md:inline-flex">
          <Plus />
          {t("add")}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>{t("quickActions")}</DropdownMenuLabel>
        {data.quickActions.length === 0 ? (
          <p className="px-2 py-1.5 text-sm text-muted-foreground">{t("noQuickActions")}</p>
        ) : (
          data.quickActions.map((a) => {
            const Icon = QUICK_ACTION_ICONS[a.key];
            return (
              <DropdownMenuItem key={a.key} onSelect={() => router.push(a.href)}>
                <Icon />
                {label(a)}
              </DropdownMenuItem>
            );
          })
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AppShell({ data, defaultOpen, children }: { data: ShellData; defaultOpen: boolean; children: ReactNode }) {
  const t = useTranslations();
  const [searchOpen, setSearchOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  return (
    <StepUpProvider totpEnabled={data.user.totpEnabled}>
      <OfflineProvider owner={{ userId: data.user.id, orgId: data.org.id }} names={{ user: data.user.name, org: data.org.name }}>
      <SidebarProvider defaultOpen={defaultOpen}>
        <a href="#main" className="sr-only z-50 rounded bg-background px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2">
          {t("common.skipToContent")}
        </a>
        <AppSidebar data={data} />
        <SidebarInset className="min-w-0">
          <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:px-4">
            <SidebarTrigger className="-ml-1 hidden md:inline-flex" aria-label={t("nav.toggleSidebar")} />
            <Separator orientation="vertical" className="mr-1 hidden h-4 md:block" />
            <Breadcrumbs />
            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              <OfflineStatus always={data.offlineQueue} />
              <Button
                variant="outline"
                size="sm"
                className="hidden w-40 justify-start gap-2 text-muted-foreground md:inline-flex lg:w-56"
                onClick={() => setSearchOpen(true)}
              >
                <Search />
                <span className="truncate">{t("nav.searchPlaceholder")}</span>
                <Kbd className="ml-auto">⌘K</Kbd>
              </Button>
              <DesktopQuickAdd data={data} />
              <UserMenu data={data} />
            </div>
          </header>
          {/* SidebarInset is the <main> landmark; this is the skip-link target. */}
          <div id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl min-w-0 flex-1 px-4 pt-4 pb-24 outline-none sm:px-6 sm:pt-6 md:pb-10">
            {children}
          </div>
          <BottomNav onSearch={() => setSearchOpen(true)} onAdd={() => setAddOpen(true)} />
        </SidebarInset>
        <CommandPalette data={data} open={searchOpen} onOpenChange={setSearchOpen} />
        <QuickActionsSheet actions={data.quickActions} open={addOpen} onOpenChange={setAddOpen} />
      </SidebarProvider>
      </OfflineProvider>
    </StepUpProvider>
  );
}

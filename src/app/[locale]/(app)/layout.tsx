import { Suspense } from "react";
import { cookies } from "next/headers";
import { setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { requirePageContext } from "@/server/auth/guards";
import { can } from "@/server/authz/authorize";
import { ACCOUNT_NAV, MAIN_NAV, SETTINGS_NAV, visibleNav } from "@/config/navigation";
import { listMyOrganizations } from "@/features/account/queries";
import { AppShell } from "@/components/shell/app-shell";
import { ShellSkeleton } from "@/components/shell/shell-skeleton";
import type { ShellData } from "@/components/shell/types";

async function Shell({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  const ctx = await requirePageContext(locale);
  const [orgs, cookieStore] = await Promise.all([listMyOrganizations(ctx.auth.userId), cookies()]);
  const perms = ctx.auth.permissions;
  const data: ShellData = {
    user: { id: ctx.auth.userId, name: ctx.session.user.name, email: ctx.session.user.email, totpEnabled: ctx.session.user.totpEnabled },
    org: { id: ctx.org.id, name: locale === "gu" && ctx.org.nameGu ? ctx.org.nameGu : ctx.org.name },
    orgs: orgs.map((o) => ({ id: o.id, name: locale === "gu" && o.nameGu ? o.nameGu : o.name })),
    main: visibleNav(MAIN_NAV, perms, ctx.uiMode),
    settings: visibleNav(SETTINGS_NAV, perms, ctx.uiMode),
    account: visibleNav(ACCOUNT_NAV, perms, ctx.uiMode),
    mode: ctx.uiMode,
    canAdvanced: can(ctx.auth, "ui.advanced"),
    canSearchPeople: can(ctx.auth, "users.read"),
    // Money entries first: they are the daily task (10–15 s quick entry, doc 10).
    offlineQueue: can(ctx.auth, "voucher.create"),
    quickActions: [
      ...(can(ctx.auth, "voucher.create")
        ? ([
            { key: "moneyOut", href: "/entries/quick?kind=OUT" },
            { key: "moneyIn", href: "/entries/quick?kind=IN" },
            { key: "transfer", href: "/entries/quick?kind=TRANSFER" },
          ] as const)
        : []),
      ...(can(ctx.auth, "users.manage") ? ([{ key: "addUser", href: "/settings/users?new=1" }] as const) : []),
    ],
  };
  return (
    <AppShell data={data} defaultOpen={cookieStore.get("sidebar_state")?.value !== "false"}>
      {children}
    </AppShell>
  );
}

export default async function AppLayout({ children, params }: LayoutProps<"/[locale]">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <Shell locale={locale}>{children}</Shell>
    </Suspense>
  );
}

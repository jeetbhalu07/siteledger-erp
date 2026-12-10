import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ChevronRight } from "lucide-react";
import type { Locale } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { requirePageContext } from "@/server/auth/guards";
import { SETTINGS_NAV, visibleNav } from "@/config/navigation";
import { NAV_ICONS } from "@/components/shell/nav-icon";
import { PageHeader } from "@/components/app/page-header";
import { PageSkeleton } from "@/components/shell/shell-skeleton";

export async function generateMetadata({ params }: PageProps<"/[locale]/settings">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "settings" });
  return { title: t("title") };
}

async function Content({ locale }: { locale: Locale }) {
  const ctx = await requirePageContext(locale);
  const items = visibleNav(SETTINGS_NAV, ctx.auth.permissions, ctx.uiMode);
  if (!items.length) notFound();
  // Namespaced translators: the root key union is too large for TypeScript to check a computed key against.
  const [t, tn] = await Promise.all([getTranslations("settings"), getTranslations("nav")]);
  return (
    <div className="grid gap-6">
      <PageHeader title={t("title")} />
      <div className="grid gap-3 sm:grid-cols-2">
        {items.map((item) => {
          const Icon = NAV_ICONS[item.icon];
          return (
            <Link
              key={item.href}
              href={item.href}
              className="group flex items-center gap-4 rounded-xl border bg-card p-4 outline-none transition-colors hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Icon className="size-5" aria-hidden />
              </span>
              <span className="grid min-w-0 flex-1">
                <span className="font-medium">{tn(item.label)}</span>
                {item.description ? <span className="text-sm text-muted-foreground">{t(item.description)}</span> : null}
              </span>
              <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />
            </Link>
          );
        })}
      </div>
    </div>
  );
}

export default async function SettingsPage({ params }: PageProps<"/[locale]/settings">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} />
    </Suspense>
  );
}

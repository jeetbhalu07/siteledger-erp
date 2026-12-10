import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { HardHat, Plus } from "lucide-react";
import type { Locale } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { can } from "@/server/authz/authorize";
import { listSites, siteFilters } from "@/features/sites/queries";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/empty-state";
import { FilterBar, FilterField } from "@/components/app/filter-bar";
import { NativeSelect } from "@/components/app/form-bits";
import { Pager } from "@/components/app/pager";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatBusinessDate } from "@/lib/dates";
import { SiteStatusBadge, ProgressBar } from "./site-bits";

export async function generateMetadata({ params }: PageProps<"/[locale]/sites">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "sites" });
  return { title: t("title") };
}

async function Content({ locale, sp }: { locale: Locale; sp: Record<string, string | string[] | undefined> }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "site.read");
  const f = siteFilters(sp);
  const [data, t] = await Promise.all([listSites(ctx, f), getTranslations("sites")]);
  const nm = (o: { name: string; nameGu: string | null }) => (locale === "gu" && o.nameGu ? o.nameGu : o.name);
  const qs = (page: number) => `/sites?${new URLSearchParams({ ...(f.q ? { q: f.q } : {}), ...(f.status ? { status: f.status } : {}), page: String(page) })}`;
  return (
    <div className="grid grid-cols-1 gap-5">
      <PageHeader title={t("title")} description={ctx.auth.allSites ? t("intro") : t("introAssigned")}
        actions={can(ctx.auth, "site.create") ? <Button asChild className="h-11"><Link href="/sites/new"><Plus className="size-4" aria-hidden />{t("add")}</Link></Button> : null} />
      <FilterBar label={t("filters")}>
        <FilterField id="sq" label={t("search")} wide><Input id="sq" name="q" type="search" defaultValue={f.q} placeholder={t("searchHint")} /></FilterField>
        <FilterField id="ss" label={t("status")}>
          <NativeSelect id="ss" name="status" defaultValue={f.status}>
            <option value="">{t("statusOpen")}</option>
            {(["UPCOMING", "ACTIVE", "ON_HOLD", "COMPLETED"] as const).map((s) => <option key={s} value={s}>{t(`status_${s}`)}</option>)}
            <option value="all">{t("statusAll")}</option>
          </NativeSelect>
        </FilterField>
      </FilterBar>
      {data.rows.length === 0 ? (
        <EmptyState icon={HardHat} title={f.q || f.status ? t("noMatch") : ctx.auth.allSites ? t("empty") : t("emptyAssigned")} />
      ) : (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {data.rows.map((s) => (
            <li key={s.id}>
              <Link href={`/sites/${s.id}`} className="flex h-full flex-col gap-3 rounded-lg border p-4 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium break-words">{nm(s)}</div>
                    <div className="text-xs text-muted-foreground">{s.code}{s.city ? ` · ${s.city}` : ""}</div>
                  </div>
                  <SiteStatusBadge status={s.status} label={t(`status_${s.status}` as never)} />
                </div>
                <ProgressBar value={s.progressPct} label={t("progressValue", { pct: s.progressPct })} />
                <div className="grid gap-0.5 text-sm text-muted-foreground">
                  {s.client ? <span>{t("client")}: {nm(s.client)}</span> : null}
                  {s.supervisor ? <span>{t("supervisor")}: {s.supervisor}</span> : null}
                  {s.expectedEndDate ? <span>{t("expectedEndDate")}: {formatBusinessDate(s.expectedEndDate)}</span> : null}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {data.total > 0 ? <Pager page={f.page} pages={data.pages} total={data.total} hrefFor={qs} /> : null}
    </div>
  );
}

export default async function SitesPage({ params, searchParams }: PageProps<"/[locale]/sites">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  const sp = await searchParams;
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} sp={sp} />
    </Suspense>
  );
}

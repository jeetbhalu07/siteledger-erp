import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CalendarRange } from "lucide-react";
import type { Locale } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { can } from "@/server/authz/authorize";
import { periodsData } from "@/features/accounting/queries";
import { monthLabel } from "@/features/accounting/labels";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/empty-state";
import { FilterBar, FilterField } from "@/components/app/filter-bar";
import { NativeSelect } from "@/components/app/form-bits";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/dates";
import { PeriodList } from "./period-list";

export async function generateMetadata({ params }: PageProps<"/[locale]/periods">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "periods" });
  return { title: t("title") };
}

async function Content({ locale, searchParams }: { locale: Locale; searchParams: PageProps<"/[locale]/periods">["searchParams"] }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "period.manage");
  const [data, sp, t] = await Promise.all([periodsData(ctx), searchParams, getTranslations("periods")]);
  if (!data.years.length) {
    return (
      <div className="grid grid-cols-1 gap-5">
        <PageHeader title={t("title")} description={t("intro")} />
        <EmptyState icon={CalendarRange} title={t("noYears")}>
          {can(ctx.auth, "business.setup") ? <Button asChild variant="outline"><Link href="/settings/business?step=year">{t("openSetup")}</Link></Button> : null}
        </EmptyState>
      </div>
    );
  }
  // Default: the year that contains today, else the latest year.
  const current = data.years.find((y) => y.start <= data.today && data.today <= y.end) ?? data.years[0]!;
  const year = data.years.find((y) => y.id === sp.fy) ?? current;
  const months = year.periods.map((p) => ({ ...p, label: monthLabel(p.start, locale), current: p.start <= data.today && data.today <= p.end }));
  const monthName = new Map(data.years.flatMap((y) => y.periods.map((p) => [p.id, monthLabel(p.start, locale)])));
  return (
    <div className="grid gap-5">
      <PageHeader title={t("title")} description={t("intro")} />
      {data.years.length > 1 ? (
        <FilterBar label={t("chooseYear")}>
          <FilterField id="p-fy" label={t("year")}>
            <NativeSelect id="p-fy" name="fy" defaultValue={year.id}>
              {data.years.map((y) => <option key={y.id} value={y.id}>{y.label}</option>)}
            </NativeSelect>
          </FilterField>
        </FilterBar>
      ) : null}
      <h2 className="font-medium">{t("yearLabel", { label: year.label })} · {t(`yearStatus_${year.status}` as never)}</h2>
      <PeriodList months={months} yearClosed={year.status === "CLOSED"} />
      <section aria-labelledby="hist" className="grid gap-2">
        <h2 id="hist" className="font-medium">{t("history")}</h2>
        {data.history.length ? (
          <ol className="grid gap-2">
            {data.history.map((h, i) => (
              <li key={i} className="grid gap-0.5 rounded-lg border p-3 text-sm">
                <span className="font-medium">{t(h.action === "ledger.period.lock" ? "eventLock" : "eventReopen", { month: (h.periodId && monthName.get(h.periodId)) || "" })}</span>
                <span className="text-xs text-muted-foreground">{[h.by, formatDateTime(h.at)].filter(Boolean).join(" · ")}</span>
                {h.action === "ledger.period.reopen" && h.reason ? <span>{h.reason}</span> : null}
              </li>
            ))}
          </ol>
        ) : <p className="text-sm text-muted-foreground">{t("noHistory")}</p>}
      </section>
    </div>
  );
}

export default async function PeriodsPage({ params, searchParams }: PageProps<"/[locale]/periods">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} searchParams={searchParams} />
    </Suspense>
  );
}

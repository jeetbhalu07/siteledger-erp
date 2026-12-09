import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowLeftRight, Landmark, Wallet } from "lucide-react";
import type { Locale } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { can } from "@/server/authz/authorize";
import { moneyData, today, ymdParam } from "@/features/accounting/queries";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/empty-state";
import { StatusBadge } from "@/components/app/status-badge";
import { Amount } from "@/components/app/amount";
import { ActivationNotice } from "@/components/app/activation-notice";
import { FilterBar, FilterField } from "@/components/app/filter-bar";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatBusinessDate } from "@/lib/dates";
import { MoneyAccountDialog } from "./money-account-dialog";

export async function generateMetadata({ params }: PageProps<"/[locale]/money">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "money" });
  return { title: t("title") };
}

/** Cash and bank accounts with balances worked out from recorded entries only (never typed in). */
async function Content({ locale, searchParams }: { locale: Locale; searchParams: PageProps<"/[locale]/money">["searchParams"] }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "reports.finance.read");
  const sp = await searchParams;
  const asOf = ymdParam(sp.asOf, today());
  const [data, t, tc] = await Promise.all([moneyData(ctx, asOf), getTranslations("money"), getTranslations("common")]);
  const name = (a: { name: string; nameGu: string | null }) => (locale === "gu" && a.nameGu ? a.nameGu : a.name);
  const canManage = can(ctx.auth, "cashbank.manage");
  const canTransfer = can(ctx.auth, "voucher.create") && data.rows.filter((r) => r.status === "ACTIVE").length > 1;
  return (
    <div className="grid grid-cols-1 gap-5">
      <PageHeader
        title={t("title")}
        description={t("intro")}
        actions={
          <>
            {canTransfer ? <Button asChild variant="outline"><Link href="/entries/new?intent=TRANSFER"><ArrowLeftRight className="size-4" aria-hidden />{t("transfer")}</Link></Button> : null}
            {canManage && data.chartReady ? <MoneyAccountDialog /> : null}
          </>
        }
      />
      {!data.activated ? <ActivationNotice canSetup={can(ctx.auth, "business.setup")}>{t("notActive")}</ActivationNotice> : null}
      {!data.chartReady ? (
        <EmptyState icon={Wallet} title={t("needsChart")}>
          {can(ctx.auth, "business.setup") ? <Button asChild variant="outline"><Link href="/settings/business?step=accounts">{t("openSetup")}</Link></Button> : null}
        </EmptyState>
      ) : data.rows.length === 0 ? (
        <EmptyState icon={Wallet} title={t("empty")} />
      ) : (
        <>
          <FilterBar label={t("asOfLabel")}>
            <FilterField id="m-asof" label={t("asOf")}><Input id="m-asof" name="asOf" type="date" defaultValue={asOf} /></FilterField>
          </FilterBar>
          <div className="grid gap-3 sm:grid-cols-3">
            {[["totalCash", data.totalCash], ["totalBank", data.totalBank], ["total", data.total]].map(([k, v]) => (
              <Card key={k} className="gap-1 py-4">
                <CardHeader className="px-4"><CardDescription>{t(k as "total")}</CardDescription></CardHeader>
                <CardContent className="px-4"><Amount value={v!} className="text-xl font-semibold" /></CardContent>
              </Card>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{t("balancesNote", { date: formatBusinessDate(asOf) })}</p>
          <ul className="grid gap-2 sm:grid-cols-2" aria-label={t("title")}>
            {data.rows.map((r) => (
              <li key={r.accountId}>
                <Link href={`/accounts/${r.accountId}`} className="flex items-center gap-3 rounded-lg border p-3 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50">
                  {r.groupKey === "cash" ? <Wallet className="size-5 shrink-0 text-muted-foreground" aria-hidden /> : <Landmark className="size-5 shrink-0 text-muted-foreground" aria-hidden />}
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="truncate font-medium">{name(r)}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {r.groupKey === "cash" ? t("cash") : [r.bankName, r.accountLast4 ? `•••• ${r.accountLast4}` : null].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="grid justify-items-end gap-1">
                    <Amount value={r.balance} className="font-semibold" />
                    {r.status !== "ACTIVE" ? <StatusBadge tone="neutral">{tc("inactive")}</StatusBadge> : null}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

export default async function MoneyPage({ params, searchParams }: PageProps<"/[locale]/money">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} searchParams={searchParams} />
    </Suspense>
  );
}

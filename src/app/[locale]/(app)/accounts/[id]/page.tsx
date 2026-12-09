import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Download, FileText } from "lucide-react";
import type { Locale } from "@/i18n/routing";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { accountDetail, defaultFrom, today, ymdParam } from "@/features/accounting/queries";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/empty-state";
import { StatusBadge } from "@/components/app/status-badge";
import { FilterBar, FilterField } from "@/components/app/filter-bar";
import { StatementTable } from "@/components/app/statement-table";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export async function generateMetadata({ params }: PageProps<"/[locale]/accounts/[id]">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "accounts" });
  return { title: t("statementTitle") };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

/** Account statement: opening balance, every recorded line in the date range, running balance and closing balance. */
async function Content({ locale, id, searchParams }: { locale: Locale; id: string; searchParams: PageProps<"/[locale]/accounts/[id]">["searchParams"] }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "reports.finance.read");
  if (!UUID.test(id)) notFound();
  const sp = await searchParams;
  const to = ymdParam(sp.to, today());
  const from = ymdParam(sp.from, defaultFrom(to));
  const d = await accountDetail(ctx, id, { from, to });
  if (!d) notFound();
  const [t, tc, tb] = await Promise.all([getTranslations("accounts"), getTranslations("common"), getTranslations("business")]);
  const a = d.account;
  const advanced = ctx.uiMode === "advanced";
  // Other accounts' history needs the advanced view (their balances read as debit/credit, not money in/out).
  if (!a.isMoney && !advanced) {
    return (
      <div className="grid grid-cols-1 gap-5">
        <PageHeader title={`${a.code} · ${locale === "gu" && a.nameGu ? a.nameGu : a.name}`} />
        <EmptyState icon={FileText} title={t("advancedOnlyHistory")} />
      </div>
    );
  }
  const exportHref = `/api/export/account?${new URLSearchParams({ id, from, to, locale })}`;
  return (
    <div className="grid gap-5">
      <PageHeader
        title={`${a.code} · ${locale === "gu" && a.nameGu ? a.nameGu : a.name}`}
        description={[t(`group_${a.groupKey}` as never), a.bank ? [a.bank.bankName, tb(`bankKind_${a.bank.kind}` as never), a.bank.last4 ? `•••• ${a.bank.last4}` : null, a.bank.branch, a.bank.ifsc].filter(Boolean).join(" · ") : null].filter(Boolean).join(" · ")}
        actions={d.statement ? <Button asChild variant="outline"><a href={exportHref} download><Download className="size-4" aria-hidden />{tc("downloadCsv")}</a></Button> : null}
      />
      <div className="flex flex-wrap gap-2">
        {a.isSystem ? <Badge variant="outline">{t("system")}</Badge> : null}
        {a.status !== "ACTIVE" ? <StatusBadge tone="neutral">{tc("inactive")}</StatusBadge> : null}
      </div>
      <FilterBar label={t("dateRange")}>
        <FilterField id="s-from" label={tc("from")}><Input id="s-from" name="from" type="date" defaultValue={from} /></FilterField>
        <FilterField id="s-to" label={tc("to")}><Input id="s-to" name="to" type="date" defaultValue={to} /></FilterField>
      </FilterBar>
      {d.statement ? <StatementTable statement={d.statement} inOut={a.isMoney} from={from} to={to} /> : <EmptyState icon={FileText} title={t("groupNoStatement")} />}
    </div>
  );
}

export default async function AccountPage({ params, searchParams }: PageProps<"/[locale]/accounts/[id]">) {
  const { locale, id } = (await params) as { locale: Locale; id: string };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} id={id} searchParams={searchParams} />
    </Suspense>
  );
}

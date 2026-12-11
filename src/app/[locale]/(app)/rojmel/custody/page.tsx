import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowDownLeft, ArrowUpRight, BookOpenText, Wallet } from "lucide-react";
import type { Locale } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { custodyData } from "@/features/cash/queries";
import { today, ymdParam } from "@/features/accounting/queries";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/empty-state";
import { StatusBadge } from "@/components/app/status-badge";
import { Amount } from "@/components/app/amount";
import { FilterBar, FilterField } from "@/components/app/filter-bar";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatBusinessDate } from "@/lib/dates";
import { CustodyAccountDialog, CustodyPolicyToggle } from "./custody-forms";

export async function generateMetadata({ params }: PageProps<"/[locale]/rojmel/custody">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "custody" });
  return { title: t("title") };
}

/**
 * Supervisor cash (P2-M9, ADR-0037): cash held by each person, from recorded entries only. Giving cash and taking it
 * back are transfers (never income or spending); what the person pays out from it is ordinary spending by site.
 */
async function Content({ locale, searchParams }: { locale: Locale; searchParams: PageProps<"/[locale]/rojmel/custody">["searchParams"] }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "rojmel.read");
  const sp = await searchParams;
  const to = ymdParam(sp.to, today());
  const from = ymdParam(sp.from, `${to.slice(0, 8)}01`);
  const [d, t, tr] = await Promise.all([custodyData(ctx, { from: from <= to ? from : to, to }), getTranslations("custody"), getTranslations("rojmel")]);
  const name = (a: { name: string; nameGu: string | null }) => (locale === "gu" && a.nameGu ? a.nameGu : a.name);
  return (
    <div className="grid grid-cols-1 gap-5">
      <PageHeader title={t("title")} description={t("intro")}
        actions={
          <>
            {d.canSetPolicy ? <CustodyPolicyToggle enabled={d.enabled} /> : null}
            {d.canManage && d.enabled && d.members.length ? <CustodyAccountDialog members={d.members} locale={locale} /> : null}
          </>
        } />
      {!d.enabled ? <p className="rounded-lg border bg-muted/40 p-3 text-sm">{t("offNote")}</p> : null}
      <FilterBar label={t("period")}>
        <FilterField id="cu-from" label={t("from")}><Input id="cu-from" name="from" type="date" defaultValue={d.from} className="h-11" /></FilterField>
        <FilterField id="cu-to" label={t("to")}><Input id="cu-to" name="to" type="date" defaultValue={d.to} className="h-11" /></FilterField>
      </FilterBar>
      <p className="text-xs text-muted-foreground">{t("note", { from: formatBusinessDate(d.from), to: formatBusinessDate(d.to) })}</p>
      {d.accounts.length === 0 ? (
        <EmptyState icon={Wallet} title={d.seesAll ? t("empty") : t("emptyOwn")} />
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2" aria-label={t("title")}>
          {d.accounts.map((a) => {
            const own = a.membershipId === d.membershipId;
            return (
              <li key={a.accountId} className="grid gap-3 rounded-lg border p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="grid min-w-0 gap-0.5">
                    <span className="truncate text-base font-semibold">{a.holder}</span>
                    <span className="truncate text-xs text-muted-foreground">{name(a)}</span>
                  </div>
                  <div className="grid justify-items-end">
                    <span className="text-xs text-muted-foreground">{t("holding")}</span>
                    <Amount value={a.closing} className="text-xl font-semibold" />
                  </div>
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
                  {([["opening", a.opening], ["given", a.transferIn], ["returned", a.transferOut], ["paid", a.paid], ["received", a.received]] as const).map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt className="text-muted-foreground">{t(`row_${k}`)}</dt>
                      <dd className="text-right"><Amount value={v} /></dd>
                    </div>
                  ))}
                </dl>
                {a.spendingBySite.length ? (
                  <div className="grid gap-1">
                    <span className="text-sm font-medium">{t("bySite")}</span>
                    <dl className="grid gap-1 text-sm">
                      {a.spendingBySite.map((s) => (
                        <div key={s.site?.id ?? "none"} className="flex justify-between gap-3">
                          <dt className="truncate">{s.site ? `${s.site.code} · ${name(s.site)}` : t("noSite")}</dt>
                          <dd><Amount value={s.amount} /></dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                ) : null}
                <p className="text-xs text-muted-foreground">
                  {a.lastCount
                    ? t("lastCount", { date: formatBusinessDate(a.lastCount.date), status: tr(`count_${a.lastCount.status}`) })
                    : t("noCount")}
                </p>
                {a.status !== "ACTIVE" ? <StatusBadge tone="neutral">{t("inactive")}</StatusBadge> : null}
                <div className="flex flex-wrap gap-2">
                  <Button asChild variant="outline" className="h-11"><Link href={`/rojmel?account=${a.accountId}`}><BookOpenText className="size-4" aria-hidden />{t("dayView")}</Link></Button>
                  {d.canGive && a.status === "ACTIVE" ? <Button asChild variant="outline" className="h-11"><Link href={`/entries/quick?kind=TRANSFER&to=${a.accountId}`}><ArrowDownLeft className="size-4" aria-hidden />{t("give")}</Link></Button> : null}
                  {(d.canGive || (own && d.canReturnOwn)) && a.status === "ACTIVE" ? <Button asChild variant="outline" className="h-11"><Link href={`/entries/quick?kind=TRANSFER&from=${a.accountId}`}><ArrowUpRight className="size-4" aria-hidden />{t("takeBack")}</Link></Button> : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export default async function CustodyPage({ params, searchParams }: PageProps<"/[locale]/rojmel/custody">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} searchParams={searchParams} />
    </Suspense>
  );
}

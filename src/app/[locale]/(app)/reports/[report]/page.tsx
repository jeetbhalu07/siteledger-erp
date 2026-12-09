import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Download, FileBarChart } from "lucide-react";
import type { Locale } from "@/i18n/routing";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { can } from "@/server/authz/authorize";
import { defaultFrom, reportQueries, today, ymdParam } from "@/features/accounting/queries";
import { REPORTS, isReportKey } from "@/features/accounting/reports";
import { monthLabel } from "@/features/accounting/labels";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/empty-state";
import { StatusBadge } from "@/components/app/status-badge";
import { Amount } from "@/components/app/amount";
import { ActivationNotice } from "@/components/app/activation-notice";
import { FilterBar, FilterField } from "@/components/app/filter-bar";
import { StatementTable } from "@/components/app/statement-table";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatBusinessDate } from "@/lib/dates";

export async function generateMetadata({ params }: PageProps<"/[locale]/reports/[report]">): Promise<Metadata> {
  const { locale, report } = await params;
  const t = await getTranslations({ locale: locale as Locale });
  const def = REPORTS.find((r) => r.key === report);
  return { title: def ? (def.advanced ? t(`acct.report_${def.msg}` as never) : t(`reports.report_${def.msg}` as never)) : t("reports.title") };
}

function Scroll({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="overflow-x-auto rounded-lg border" role="region" aria-label={label} tabIndex={0}>{children}</div>;
}

async function Content({ locale, report, searchParams }: { locale: Locale; report: string; searchParams: PageProps<"/[locale]/reports/[report]">["searchParams"] }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "reports.finance.read");
  if (!isReportKey(report)) notFound();
  const def = REPORTS.find((r) => r.key === report)!;
  const advanced = ctx.uiMode === "advanced";
  if (def.advanced && !advanced) notFound();
  const sp = await searchParams;
  const to = ymdParam(sp.to, today());
  const from = ymdParam(sp.from, defaultFrom(to));
  const asOf = ymdParam(sp.asOf, today());
  const [t, ta, tc, te, tp, status] = await Promise.all([
    getTranslations("reports"), getTranslations("acct"), getTranslations("common"), getTranslations("entries"), getTranslations("periods"), reportQueries.status(ctx),
  ]);
  const title = def.advanced ? ta(`report_${def.msg}` as never) : t(`report_${def.msg}` as never);
  const name = (a: { name: string; nameGu: string | null }) => (locale === "gu" && a.nameGu ? a.nameGu : a.name);
  const exportParams: Record<string, string> = def.range ? { from, to } : report === "trial-balance" ? { asOf } : {};
  const exportHref = report === "opening" ? null : `/api/export/${report}?${new URLSearchParams({ ...exportParams, locale })}`;

  let body: React.ReactNode = null;
  if (report === "cash-book" || report === "bank-book") {
    const books = await reportQueries.moneyBook(ctx, report === "cash-book" ? "cash" : "bank", from, to);
    body = books.length ? (
      <div className="grid gap-5">{books.map((b) => <StatementTable key={b.account.id} statement={b} inOut from={from} to={to} caption={name(b.account)} />)}</div>
    ) : <EmptyState icon={FileBarChart} title={t("noMoneyAccounts")} />;
  } else if (report === "register") {
    const rows = await reportQueries.journal(ctx, from, to);
    body = rows.length ? (
      <Scroll label={title}>
        <Table className="min-w-[36rem]">
          <TableHeader><TableRow><TableHead>{t("colDate")}</TableHead><TableHead>{t("colNumber")}</TableHead><TableHead>{t("colKind")}</TableHead><TableHead>{t("colNote")}</TableHead><TableHead className="text-right">{t("colAmount")}</TableHead></TableRow></TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="whitespace-nowrap">{formatBusinessDate(r.entryDate)}</TableCell>
                <TableCell className="whitespace-nowrap">{r.voucherNumber}{r.status === "REVERSED" ? <span className="ml-2"><StatusBadge tone="danger">{te("status_REVERSED")}</StatusBadge></span> : null}</TableCell>
                <TableCell>{te.has(`intent_${r.intent}` as never) ? te(`intent_${r.intent}` as never) : t("kindReversal")}</TableCell>
                <TableCell className="max-w-72 truncate">{r.narration}</TableCell>
                <TableCell className="text-right"><Amount value={r.total} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Scroll>
    ) : <EmptyState icon={FileBarChart} title={t("noEntries")} />;
  } else if (report === "periods") {
    const years = await reportQueries.periods(ctx);
    body = years.length ? (
      <div className="grid gap-5">
        {years.map((y) => (
          <Scroll key={y.id} label={y.label}>
            <Table>
              <caption className="px-3 pt-3 text-left text-sm font-medium">{tp("yearLabel", { label: y.label })} · {tp(`yearStatus_${y.status}` as never)}</caption>
              <TableHeader><TableRow><TableHead>{tp("month")}</TableHead><TableHead>{tp("status")}</TableHead><TableHead className="text-right">{tp("entries")}</TableHead></TableRow></TableHeader>
              <TableBody>
                {y.periods.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>{monthLabel(p.start, locale)}</TableCell>
                    <TableCell><StatusBadge tone={p.status === "LOCKED" ? "warning" : "success"}>{tp(`status_${p.status}` as never)}</StatusBadge></TableCell>
                    <TableCell className="text-right tabular-nums">{p.entries}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Scroll>
        ))}
      </div>
    ) : <EmptyState icon={FileBarChart} title={tp("noYears")} />;
  } else if (report === "trial-balance") {
    const tb = await reportQueries.trialBalance(ctx, asOf);
    body = tb.rows.length ? (
      <div className="grid gap-3">
        <div>{tb.balanced ? <StatusBadge tone="success">{ta("tbBalanced")}</StatusBadge> : <StatusBadge tone="danger">{ta("tbNotBalanced")}</StatusBadge>}</div>
        <Scroll label={title}>
          <Table className="min-w-[32rem]">
            <TableHeader><TableRow><TableHead>{ta("code")}</TableHead><TableHead>{ta("account")}</TableHead><TableHead className="text-right">{ta("debit")}</TableHead><TableHead className="text-right">{ta("credit")}</TableHead></TableRow></TableHeader>
            <TableBody>
              {tb.rows.map((r) => (
                <TableRow key={r.accountId}>
                  <TableCell className="tabular-nums">{r.code}</TableCell>
                  <TableCell>{name(r)}</TableCell>
                  <TableCell className="text-right">{r.side === "DR" ? <Amount value={r.balance} /> : null}</TableCell>
                  <TableCell className="text-right">{r.side === "CR" ? <Amount value={r.balance} /> : null}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter><TableRow><TableCell colSpan={2}>{ta("total")}</TableCell><TableCell className="text-right"><Amount value={tb.totalDebit} /></TableCell><TableCell className="text-right"><Amount value={tb.totalCredit} /></TableCell></TableRow></TableFooter>
          </Table>
        </Scroll>
      </div>
    ) : <EmptyState icon={FileBarChart} title={t("noEntries")} />;
  } else if (report === "general-ledger") {
    const gl = await reportQueries.generalLedger(ctx, from, to);
    body = gl.accounts.length ? (
      <div className="grid gap-5">
        {gl.truncated ? <p className="text-sm text-muted-foreground">{ta("glTruncated")}</p> : null}
        {gl.accounts.map((a) => <StatementTable key={a.account.id} statement={a} inOut={false} from={from} to={to} caption={`${a.account.code} · ${name(a.account)}`} />)}
      </div>
    ) : <EmptyState icon={FileBarChart} title={t("noEntries")} />;
  } else if (report === "journal") {
    const rows = await reportQueries.journal(ctx, from, to);
    body = rows.length ? (
      <Scroll label={title}>
        <Table className="min-w-[40rem]">
          <TableHeader><TableRow><TableHead>{t("colDate")}</TableHead><TableHead>{t("colNumber")}</TableHead><TableHead>{ta("account")}</TableHead><TableHead className="text-right">{ta("debit")}</TableHead><TableHead className="text-right">{ta("credit")}</TableHead></TableRow></TableHeader>
          <TableBody>
            {rows.flatMap((e) => [
              <TableRow key={e.id} className="bg-muted/40">
                <TableCell className="whitespace-nowrap font-medium">{formatBusinessDate(e.entryDate)}</TableCell>
                <TableCell className="whitespace-nowrap font-medium">{e.voucherNumber}</TableCell>
                <TableCell colSpan={3} className="max-w-96 truncate text-muted-foreground">{e.narration}</TableCell>
              </TableRow>,
              ...e.lines.map((l, i) => (
                <TableRow key={`${e.id}-${i}`}>
                  <TableCell /><TableCell className="tabular-nums text-muted-foreground">{l.code}</TableCell>
                  <TableCell>{name(l)}</TableCell>
                  <TableCell className="text-right">{l.debit !== "0.00" ? <Amount value={l.debit} /> : null}</TableCell>
                  <TableCell className="text-right">{l.credit !== "0.00" ? <Amount value={l.credit} /> : null}</TableCell>
                </TableRow>
              )),
            ])}
          </TableBody>
        </Table>
      </Scroll>
    ) : <EmptyState icon={FileBarChart} title={t("noEntries")} />;
  } else if (report === "opening") {
    const o = await reportQueries.opening(ctx);
    body = o ? (
      <div className="grid gap-3">
        <p className="text-sm">{ta("openingRecorded", { number: o.voucherNumber, date: formatBusinessDate(o.entryDate), lines: o.lines })}</p>
        <div>{o.balanced ? <StatusBadge tone="success">{ta("tbBalanced")}</StatusBadge> : <StatusBadge tone="danger">{ta("tbNotBalanced")}</StatusBadge>}</div>
        <Scroll label={title}>
          <Table>
            <TableHeader><TableRow><TableHead>{ta("classCol")}</TableHead><TableHead className="text-right">{ta("debit")}</TableHead><TableHead className="text-right">{ta("credit")}</TableHead></TableRow></TableHeader>
            <TableBody>
              {Object.entries(o.byClass).map(([cls, v]) => (
                <TableRow key={cls}><TableCell>{ta(`class_${cls}` as never)}</TableCell><TableCell className="text-right"><Amount value={v.debit} /></TableCell><TableCell className="text-right"><Amount value={v.credit} /></TableCell></TableRow>
              ))}
            </TableBody>
            <TableFooter><TableRow><TableCell>{ta("total")}</TableCell><TableCell className="text-right"><Amount value={o.totalDebit} /></TableCell><TableCell className="text-right"><Amount value={o.totalCredit} /></TableCell></TableRow></TableFooter>
          </Table>
        </Scroll>
      </div>
    ) : <EmptyState icon={FileBarChart} title={ta("noOpening")} />;
  }

  return (
    <div className="grid grid-cols-1 gap-5">
      <PageHeader
        title={title}
        description={def.advanced ? ta(`reportDesc_${def.msg}` as never) : t(`reportDesc_${def.msg}` as never)}
        actions={exportHref ? <Button asChild variant="outline"><a href={exportHref} download><Download className="size-4" aria-hidden />{tc("downloadCsv")}</a></Button> : null}
      />
      {!status.activated ? <ActivationNotice canSetup={can(ctx.auth, "business.setup")}>{t("notActive")}</ActivationNotice> : null}
      {def.range ? (
        <FilterBar label={t("dateRange")}>
          <FilterField id="r-from" label={tc("from")}><Input id="r-from" name="from" type="date" defaultValue={from} /></FilterField>
          <FilterField id="r-to" label={tc("to")}><Input id="r-to" name="to" type="date" defaultValue={to} /></FilterField>
        </FilterBar>
      ) : report === "trial-balance" ? (
        <FilterBar label={t("dateRange")}>
          <FilterField id="r-asof" label={t("asOf")}><Input id="r-asof" name="asOf" type="date" defaultValue={asOf} /></FilterField>
        </FilterBar>
      ) : null}
      {body}
      <p className="text-xs text-muted-foreground">{t("ledgerOnlyNote")}</p>
    </div>
  );
}

export default async function ReportPage({ params, searchParams }: PageProps<"/[locale]/reports/[report]">) {
  const { locale, report } = (await params) as { locale: Locale; report: string };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} report={report} searchParams={searchParams} />
    </Suspense>
  );
}

import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Plus, ReceiptText } from "lucide-react";
import type { Locale } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { can } from "@/server/authz/authorize";
import { ENTRY_STATUSES, listEntries, reportQueries } from "@/features/accounting/queries";
import { ENTRY_INTENT_FILTERS, ENTRY_TONE } from "@/features/accounting/labels";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/empty-state";
import { StatusBadge } from "@/components/app/status-badge";
import { Pager } from "@/components/app/pager";
import { Amount } from "@/components/app/amount";
import { ActivationNotice } from "@/components/app/activation-notice";
import { FilterBar, FilterField } from "@/components/app/filter-bar";
import { NativeSelect } from "@/components/app/form-bits";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatBusinessDate } from "@/lib/dates";

export async function generateMetadata({ params }: PageProps<"/[locale]/entries">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "entries" });
  return { title: t("title") };
}

const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

async function Content({ locale, searchParams }: { locale: Locale; searchParams: PageProps<"/[locale]/entries">["searchParams"] }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "voucher.read");
  const sp = await searchParams;
  const f = {
    status: str(sp.status), intent: str(sp.intent), q: str(sp.q),
    from: /^\d{4}-\d{2}-\d{2}$/u.test(str(sp.from)) ? str(sp.from) : "", to: /^\d{4}-\d{2}-\d{2}$/u.test(str(sp.to)) ? str(sp.to) : "",
    page: Math.max(1, Number.parseInt(str(sp.page) || "1", 10) || 1),
  };
  const [result, status, t] = await Promise.all([listEntries(ctx, f), reportQueries.status(ctx), getTranslations("entries")]);
  const tc = await getTranslations("common");
  const advanced = ctx.uiMode === "advanced";
  const name = (a: { name: string; nameGu: string | null } | null) => (a ? (locale === "gu" && a.nameGu ? a.nameGu : a.name) : "");
  const hrefFor = (p: number) => `/entries?${new URLSearchParams({ ...Object.fromEntries(Object.entries(f).filter(([k, v]) => k !== "page" && v)), page: String(p) } as Record<string, string>)}`;
  const intents = ENTRY_INTENT_FILTERS.filter((i) => advanced || (i !== "MANUAL_JOURNAL" && i !== "OPENING_BALANCE"));
  const filtered = !!(f.status || f.intent || f.q || f.from || f.to);

  return (
    <div className="grid grid-cols-1 gap-5">
      <PageHeader
        title={t("title")}
        description={t("intro")}
        actions={can(ctx.auth, "voucher.create") ? (
          <Button asChild><Link href="/entries/new"><Plus className="size-4" aria-hidden />{t("new")}</Link></Button>
        ) : null}
      />
      {!status.activated ? <ActivationNotice canSetup={can(ctx.auth, "business.setup")}>{t("notActiveDrafts")}</ActivationNotice> : null}
      {result.waiting > 0 && f.status !== "PENDING_APPROVAL" ? (
        <Link href="/entries?status=PENDING_APPROVAL" className="w-fit rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm font-medium">
          {t("waitingCount", { count: result.waiting })}
        </Link>
      ) : null}
      <FilterBar label={t("filters")}>
        <FilterField id="f-q" label={tc("search")} wide><Input id="f-q" name="q" type="search" defaultValue={f.q} placeholder={t("searchPlaceholder")} /></FilterField>
        <FilterField id="f-status" label={t("status")}>
          <NativeSelect id="f-status" name="status" defaultValue={f.status}>
            <option value="">{tc("all")}</option>
            {ENTRY_STATUSES.map((s) => <option key={s} value={s}>{t(`status_${s}`)}</option>)}
          </NativeSelect>
        </FilterField>
        <FilterField id="f-intent" label={t("kind")}>
          <NativeSelect id="f-intent" name="intent" defaultValue={f.intent}>
            <option value="">{tc("all")}</option>
            {intents.map((i) => <option key={i} value={i}>{t(`intent_${i}`)}</option>)}
          </NativeSelect>
        </FilterField>
        <FilterField id="f-from" label={tc("from")}><Input id="f-from" name="from" type="date" defaultValue={f.from} /></FilterField>
        <FilterField id="f-to" label={tc("to")}><Input id="f-to" name="to" type="date" defaultValue={f.to} /></FilterField>
      </FilterBar>
      {result.rows.length === 0 ? (
        <EmptyState icon={ReceiptText} title={filtered ? t("emptyFiltered") : t("empty")}>
          {!filtered && can(ctx.auth, "voucher.create") ? <Button asChild variant="outline"><Link href="/entries/new">{t("new")}</Link></Button> : null}
        </EmptyState>
      ) : (
        <>
          <ul className="grid gap-2 md:hidden" aria-label={t("title")}>
            {result.rows.map((r) => (
              <li key={r.id}>
                <Link href={`/entries/${r.id}`} className="grid gap-1 rounded-lg border p-3 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50">
                  <span className="flex items-start justify-between gap-2">
                    <span className="min-w-0 truncate font-medium">{t(`intent_${r.intent}` as never)}{r.account ? ` · ${name(r.account)}` : ""}</span>
                    <Amount value={r.amount} className="font-semibold" />
                  </span>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <span>{formatBusinessDate(r.date)}</span>
                    {r.number ? <span>{r.number}</span> : null}
                    {r.counterparty ? <span className="truncate">{r.counterparty}</span> : null}
                    <StatusBadge tone={ENTRY_TONE[r.status]}>{t(`status_${r.status}`)}</StatusBadge>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("date")}</TableHead>
                  <TableHead>{t("number")}</TableHead>
                  <TableHead>{t("kind")}</TableHead>
                  <TableHead>{t("details")}</TableHead>
                  <TableHead>{t("status")}</TableHead>
                  <TableHead className="text-right">{t("amount")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap">{formatBusinessDate(r.date)}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      <Link href={`/entries/${r.id}`} className="font-medium text-primary underline-offset-4 hover:underline">{r.number ?? t("noNumber")}</Link>
                    </TableCell>
                    <TableCell>{t(`intent_${r.intent}` as never)}</TableCell>
                    <TableCell className="max-w-72">
                      <span className="block truncate">{[name(r.account), r.counterparty, r.narration].filter(Boolean).join(" · ")}</span>
                    </TableCell>
                    <TableCell><StatusBadge tone={ENTRY_TONE[r.status]}>{t(`status_${r.status}`)}</StatusBadge></TableCell>
                    <TableCell className="text-right"><Amount value={r.amount} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <Pager page={f.page} pages={result.pages} total={result.total} hrefFor={hrefFor} />
        </>
      )}
    </div>
  );
}

export default async function EntriesPage({ params, searchParams }: PageProps<"/[locale]/entries">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} searchParams={searchParams} />
    </Suspense>
  );
}

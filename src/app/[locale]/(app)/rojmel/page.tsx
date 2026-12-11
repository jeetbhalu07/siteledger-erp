import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowLeftRight, BookOpenText, ChevronLeft, ChevronRight, ClipboardList, FileText, Landmark, TriangleAlert, Wallet } from "lucide-react";
import type { Locale } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { can } from "@/server/authz/authorize";
import { rojmelData } from "@/features/cash/queries";
import { ymdParam, today } from "@/features/accounting/queries";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/empty-state";
import { StatusBadge } from "@/components/app/status-badge";
import { Amount } from "@/components/app/amount";
import { ActivationNotice } from "@/components/app/activation-notice";
import { FilterBar, FilterField } from "@/components/app/filter-bar";
import { NativeSelect } from "@/components/app/form-bits";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatBusinessDate } from "@/lib/dates";
import { DayCloseDialog } from "./day-close-dialog";

export async function generateMetadata({ params }: PageProps<"/[locale]/rojmel">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "rojmel" });
  return { title: t("title") };
}

const uuid = (v: unknown) => (typeof v === "string" && /^[0-9a-f-]{36}$/iu.test(v) ? v : null);
const signed = (v: string) => (v.startsWith("-") ? { dir: "out" as const, amount: v.slice(1) } : v === "0.00" ? null : { dir: "in" as const, amount: v });

/**
 * Daily Rojmel (P2-M8): one day of cash and bank, worked out from recorded entries only. Entries not yet recorded
 * are listed apart and are not in any total. Money in is not income; money out is not spending; transfers are apart.
 */
async function Content({ locale, searchParams }: { locale: Locale; searchParams: PageProps<"/[locale]/rojmel">["searchParams"] }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "rojmel.read");
  const sp = await searchParams;
  const date = ymdParam(sp.date, today());
  const [d, t, te] = await Promise.all([
    rojmelData(ctx, { date, accountId: uuid(sp.account), siteId: uuid(sp.site) }),
    getTranslations("rojmel"), getTranslations("entries"),
  ]);
  const name = (a: { name: string; nameGu: string | null }) => (locale === "gu" && a.nameGu ? a.nameGu : a.name);
  const qs = (over: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const cur = { date, account: uuid(sp.account), site: d.siteId, ...over };
    for (const [k, v] of Object.entries(cur)) if (v) p.set(k, v);
    return `/rojmel?${p.toString()}`;
  };
  const cashAccounts = d.accounts.filter((a) => a.kind === "cash");
  const bankAccounts = d.accounts.filter((a) => a.kind === "bank");
  const statusLabel = (s: string) => t(`pending_${s}` as "pending_DRAFT");

  const group = (k: "cash" | "bank") => {
    const g = d[k];
    const items: [string, string, string?][] = d.siteId
      ? [["received", g.received], ["paid", g.paid], ["transferIn", g.transferIn], ["transferOut", g.transferOut]]
      : [["opening", g.opening], ["received", g.received], ["paid", g.paid], ["transferIn", g.transferIn], ["transferOut", g.transferOut], ["closing", g.closing, "font-semibold"]];
    return (
      <Card className="gap-2 py-4">
        <CardHeader className="px-4">
          <CardTitle className="flex items-center gap-2 text-base">
            {k === "cash" ? <Wallet className="size-4" aria-hidden /> : <Landmark className="size-4" aria-hidden />}{t(k === "cash" ? "cashTitle" : "bankTitle")}
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
            {items.map(([key, v, cls]) => (
              <div key={key} className="contents">
                <dt className="text-muted-foreground">{t(`sum_${key}` as "sum_opening")}</dt>
                <dd className={`text-right ${cls ?? ""}`}><Amount value={v} /></dd>
              </div>
            ))}
          </dl>
          {!g.consistent ? <p className="mt-2 text-xs text-destructive">{t("inconsistent")}</p> : null}
        </CardContent>
      </Card>
    );
  };

  return (
    <div className="grid grid-cols-1 gap-5">
      <PageHeader title={t("title")} description={t("intro")}
        actions={
          <>
            <Button asChild variant="outline" className="h-11"><Link href="/rojmel/closes"><ClipboardList className="size-4" aria-hidden />{t("countsLink")}</Link></Button>
            <Button asChild variant="outline" className="h-11"><Link href="/rojmel/custody"><Wallet className="size-4" aria-hidden />{t("custodyLink")}</Link></Button>
          </>
        } />
      {!d.activated ? <ActivationNotice canSetup={can(ctx.auth, "business.setup")}>{t("notActive")}</ActivationNotice> : null}

      <div className="flex items-center justify-between gap-2">
        <Button asChild variant="ghost" className="h-11"><Link href={qs({ date: d.prev })} aria-label={t("prevDay")}><ChevronLeft className="size-4" aria-hidden />{t("prevDayShort")}</Link></Button>
        <p className="text-center text-base font-semibold" aria-live="polite">{formatBusinessDate(date)}{date === d.today ? ` · ${t("today")}` : ""}</p>
        {d.next ? <Button asChild variant="ghost" className="h-11"><Link href={qs({ date: d.next })} aria-label={t("nextDay")}>{t("nextDayShort")}<ChevronRight className="size-4" aria-hidden /></Link></Button> : <span className="w-16" />}
      </div>

      <FilterBar label={t("filters")}>
        <FilterField id="r-date" label={t("date")}><Input id="r-date" name="date" type="date" max={d.today} defaultValue={date} className="h-11" /></FilterField>
        <FilterField id="r-account" label={t("account")}>
          <NativeSelect id="r-account" name="account" defaultValue={uuid(sp.account) ?? ""} className="h-11">
            <option value="">{t("allAccounts")}</option>
            {d.filterAccounts.map((a) => <option key={a.id} value={a.id}>{name(a)}</option>)}
          </NativeSelect>
        </FilterField>
        <FilterField id="r-site" label={t("site")}>
          <NativeSelect id="r-site" name="site" defaultValue={d.siteId ?? ""} className="h-11">
            <option value="">{t("allSites")}</option>
            {d.sites.map((s) => <option key={s.id} value={s.id}>{s.code} · {name(s)}</option>)}
          </NativeSelect>
        </FilterField>
      </FilterBar>

      {d.accounts.length === 0 ? (
        <EmptyState icon={BookOpenText} title={d.seesAll ? t("noAccounts") : t("noOwnCash")}>{d.seesAll ? null : t("noOwnCashBody")}</EmptyState>
      ) : (
        <>
          {d.siteId ? <p className="rounded-lg border bg-muted/40 p-3 text-sm">{t("siteNote")}</p> : null}
          <section aria-labelledby="r-totals" className="grid gap-3">
            <h2 id="r-totals" className="sr-only">{t("totals")}</h2>
            <div className="grid gap-3 md:grid-cols-2">
              {cashAccounts.length ? group("cash") : null}
              {bankAccounts.length ? group("bank") : null}
            </div>
            <p className="text-xs text-muted-foreground">{t("movementNote")}</p>
          </section>

          <section aria-labelledby="r-accounts" className="grid gap-2">
            <h2 id="r-accounts" className="text-lg font-semibold">{t("accountsTitle")}</h2>
            <ul className="grid gap-2 md:grid-cols-2">
              {d.accounts.map((a) => (
                <li key={a.accountId} className="grid gap-2 rounded-lg border p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="grid min-w-0 gap-0.5">
                      <span className="truncate font-medium">{name(a)}</span>
                      <span className="text-xs text-muted-foreground">{a.kind === "cash" ? (a.holder ? t("heldBy", { name: a.holder }) : t("officeCash")) : t("bank")}</span>
                    </div>
                    {a.count ? (
                      <StatusBadge tone={a.count.stale ? "warning" : a.count.difference !== "0.00" ? "danger" : "success"}>
                        {a.count.stale ? t("countChanged") : a.count.status === "REVIEWED" ? t("countReviewed") : t("countSubmitted")}
                      </StatusBadge>
                    ) : null}
                  </div>
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm sm:grid-cols-4">
                    {([["opening", a.opening], ["amountIn", a.amountIn], ["amountOut", a.amountOut], ["closing", a.closing]] as const).map(([k, v]) => (
                      <div key={k} className="grid">
                        <dt className="text-xs text-muted-foreground">{t(`acc_${k}`)}</dt>
                        <dd><Amount value={v} className={k === "closing" ? "font-semibold" : ""} /></dd>
                      </div>
                    ))}
                  </dl>
                  {a.count && a.count.difference !== "0.00" ? (
                    <p className="flex items-center gap-1.5 text-sm text-destructive"><TriangleAlert className="size-4" aria-hidden />{t("countDifference")} <Amount value={a.count.difference.replace(/^-/u, "")} />{a.count.difference.startsWith("-") ? ` (${t("short")})` : ` (${t("extra")})`}</p>
                  ) : null}
                  {a.kind === "cash" && d.canCount && !a.count && a.status === "ACTIVE" ? (
                    <DayCloseDialog accountId={a.accountId} accountName={name(a)} date={date} expected={a.closing} fingerprint={a.fingerprint} />
                  ) : null}
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="r-entries" className="grid gap-2">
            <h2 id="r-entries" className="text-lg font-semibold">{t("entriesTitle")}</h2>
            {d.rows.filter((r) => !r.transfer).length === 0 ? <p className="text-sm text-muted-foreground">{t("noEntries")}</p> : (
              <ul className="grid gap-2">
                {d.rows.filter((r) => !r.transfer).map((r) => {
                  const cash = signed(r.cash);
                  const bank = signed(r.bank);
                  const body = (
                    <>
                      <span className="grid min-w-0 flex-1 gap-0.5">
                        <span className="truncate font-medium">{r.category ? name(r.category) : te(`intent_${r.intent}` as "intent_MONEY_OUT")}</span>
                        <span className="truncate text-xs text-muted-foreground">
                          {[r.number, r.party ? name(r.party) : null, r.sites.join(", ") || null, r.narration].filter(Boolean).join(" · ")}
                        </span>
                        <span className="flex flex-wrap gap-1.5">
                          {r.correction ? <StatusBadge tone="warning">{t("correction")}</StatusBadge> : <StatusBadge tone="success">{t("recorded")}</StatusBadge>}
                          {r.documents ? <StatusBadge tone="neutral"><FileText className="size-3" aria-hidden />{t("bills", { count: r.documents })}</StatusBadge> : null}
                        </span>
                      </span>
                      <span className="grid justify-items-end gap-0.5 text-sm">
                        {cash ? <span className={cash.dir === "in" ? "text-success" : ""}>{t(cash.dir === "in" ? "cashIn" : "cashOut")} <Amount value={cash.amount} className="font-semibold" /></span> : null}
                        {bank ? <span className={bank.dir === "in" ? "text-success" : ""}>{t(bank.dir === "in" ? "bankIn" : "bankOut")} <Amount value={bank.amount} className="font-semibold" /></span> : null}
                      </span>
                    </>
                  );
                  return (
                    <li key={r.entryId}>
                      {d.canOpenEntries && r.voucherId
                        ? <Link href={`/entries/${r.voucherId}`} className="flex items-start gap-3 rounded-lg border p-3 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50">{body}</Link>
                        : <div className="flex items-start gap-3 rounded-lg border p-3">{body}</div>}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section aria-labelledby="r-transfers" className="grid gap-2">
            <h2 id="r-transfers" className="flex items-center gap-2 text-lg font-semibold"><ArrowLeftRight className="size-4" aria-hidden />{t("transfersTitle")}</h2>
            <p className="text-xs text-muted-foreground">{t("transfersNote")}</p>
            {d.transfers.length === 0 ? <p className="text-sm text-muted-foreground">{t("noTransfers")}</p> : (
              <ul className="grid gap-2">
                {d.transfers.map((r) => {
                  const from = r.moves.filter((m) => m.amountOut !== "0.00").map((m) => name(m)).join(", ") || t("notShown");
                  const to = r.moves.filter((m) => m.amountIn !== "0.00").map((m) => name(m)).join(", ") || t("notShown");
                  const amount = r.moves.reduce((acc, m) => (m.amountIn !== "0.00" ? m.amountIn : m.amountOut !== "0.00" ? m.amountOut : acc), "0.00");
                  const body = (
                    <>
                      <span className="grid min-w-0 flex-1 gap-0.5">
                        <span className="truncate font-medium">{from} → {to}</span>
                        <span className="truncate text-xs text-muted-foreground">{[r.number, r.narration].filter(Boolean).join(" · ")}</span>
                        {r.correction ? <StatusBadge tone="warning">{t("correction")}</StatusBadge> : null}
                      </span>
                      <Amount value={amount} className="font-semibold" />
                    </>
                  );
                  return (
                    <li key={r.entryId}>
                      {d.canOpenEntries && r.voucherId
                        ? <Link href={`/entries/${r.voucherId}`} className="flex items-start gap-3 rounded-lg border p-3 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50">{body}</Link>
                        : <div className="flex items-start gap-3 rounded-lg border p-3">{body}</div>}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section aria-labelledby="r-spending" className="grid gap-2">
            <h2 id="r-spending" className="text-lg font-semibold">{t("spendingTitle")}</h2>
            <p className="text-xs text-muted-foreground">{t("spendingNote")}</p>
            {d.spending.byCategory.length === 0 ? <p className="text-sm text-muted-foreground">{t("noSpending")}</p> : (
              <dl className="grid gap-1 rounded-lg border p-3 text-sm">
                {d.spending.byCategory.map((c) => (
                  <div key={`${c.categorised}-${c.name}`} className="flex items-center justify-between gap-3">
                    <dt className="min-w-0 truncate">{name(c)}{c.categorised ? "" : ` (${t("noCategory")})`}</dt>
                    <dd><Amount value={c.amount} /></dd>
                  </div>
                ))}
                <div className="mt-1 flex items-center justify-between gap-3 border-t pt-2 font-semibold">
                  <dt>{t("spendingTotal")}</dt>
                  <dd><Amount value={d.spending.total} /></dd>
                </div>
              </dl>
            )}
          </section>

          <section aria-labelledby="r-pending" className="grid gap-2">
            <h2 id="r-pending" className="text-lg font-semibold">{t("pendingTitle")}</h2>
            <p className="text-xs text-muted-foreground">{t("pendingNote")}</p>
            {d.pending.length === 0 ? <p className="text-sm text-muted-foreground">{t("noPending")}</p> : (
              <ul className="grid gap-2">
                {d.pending.map((p) => {
                  const body = (
                    <>
                      <span className="grid min-w-0 flex-1 gap-0.5">
                        <span className="truncate font-medium">{p.category ? name(p.category) : te(`intent_${p.intent}` as "intent_MONEY_OUT")}</span>
                        <span className="truncate text-xs text-muted-foreground">{[p.party ? name(p.party) : null, p.site].filter(Boolean).join(" · ")}</span>
                      </span>
                      <span className="grid justify-items-end gap-1">
                        <Amount value={p.amount} className="text-muted-foreground" />
                        <StatusBadge tone="neutral">{statusLabel(p.status)}</StatusBadge>
                      </span>
                    </>
                  );
                  return (
                    <li key={p.id}>
                      {d.canOpenEntries
                        ? <Link href={`/entries/${p.id}`} className="flex items-center gap-3 rounded-lg border border-dashed p-3 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50">{body}</Link>
                        : <div className="flex items-center gap-3 rounded-lg border border-dashed p-3">{body}</div>}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}

export default async function RojmelPage({ params, searchParams }: PageProps<"/[locale]/rojmel">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} searchParams={searchParams} />
    </Suspense>
  );
}

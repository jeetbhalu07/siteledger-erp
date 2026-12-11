import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ClipboardList, FileText, TriangleAlert } from "lucide-react";
import type { Locale } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { dayClosesData } from "@/features/cash/queries";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/empty-state";
import { StatusBadge } from "@/components/app/status-badge";
import { Amount } from "@/components/app/amount";
import { FilterBar, FilterField } from "@/components/app/filter-bar";
import { NativeSelect } from "@/components/app/form-bits";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { Button } from "@/components/ui/button";
import { formatBusinessDate, formatDateTime } from "@/lib/dates";
import { CloseActions } from "../close-actions";

export async function generateMetadata({ params }: PageProps<"/[locale]/rojmel/closes">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "rojmel" });
  return { title: t("countsTitle") };
}

const STATUSES = ["SUBMITTED", "REVIEWED", "REOPENED"] as const;
const uuid = (v: unknown) => (typeof v === "string" && /^[0-9a-f-]{36}$/iu.test(v) ? v : null);

/** Cash counts: what was counted, the difference (recorded only, N9), review and reopening history. */
async function Content({ locale, searchParams }: { locale: Locale; searchParams: PageProps<"/[locale]/rojmel/closes">["searchParams"] }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "rojmel.read");
  const sp = await searchParams;
  const status = STATUSES.find((s) => s === sp.status) ?? null;
  const [d, t] = await Promise.all([dayClosesData(ctx, { accountId: uuid(sp.account), status }), getTranslations("rojmel")]);
  const name = (a: { name: string; nameGu: string | null }) => (locale === "gu" && a.nameGu ? a.nameGu : a.name);
  return (
    <div className="grid grid-cols-1 gap-5">
      <PageHeader title={t("countsTitle")} description={t("countsIntro")}
        actions={<Button asChild variant="outline" className="h-11"><Link href="/rojmel">{t("backToDay")}</Link></Button>} />
      <FilterBar label={t("filters")}>
        <FilterField id="c-account" label={t("account")}>
          <NativeSelect id="c-account" name="account" defaultValue={uuid(sp.account) ?? ""} className="h-11">
            <option value="">{t("allCashAccounts")}</option>
            {d.accounts.map((a) => <option key={a.id} value={a.id}>{name(a)}</option>)}
          </NativeSelect>
        </FilterField>
        <FilterField id="c-status" label={t("status")}>
          <NativeSelect id="c-status" name="status" defaultValue={status ?? ""} className="h-11">
            <option value="">{t("allStatuses")}</option>
            {STATUSES.map((s) => <option key={s} value={s}>{t(`count_${s}`)}</option>)}
          </NativeSelect>
        </FilterField>
      </FilterBar>
      {d.rows.length === 0 ? <EmptyState icon={ClipboardList} title={t("noCounts")} /> : (
        <ul className="grid gap-3" aria-label={t("countsTitle")}>
          {d.rows.map((r) => {
            const short = r.difference.startsWith("-");
            return (
              <li key={r.id} className="grid gap-2 rounded-lg border p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="grid min-w-0 gap-0.5">
                    <span className="font-medium">{formatBusinessDate(r.date)} · {name(r.account)}</span>
                    {r.holder ? <span className="text-xs text-muted-foreground">{t("heldBy", { name: r.holder })}</span> : null}
                  </div>
                  <span className="flex flex-wrap gap-1.5">
                    <StatusBadge tone={r.status === "REVIEWED" ? "success" : r.status === "REOPENED" ? "neutral" : "warning"}>{t(`count_${r.status}`)}</StatusBadge>
                    {r.stale ? <StatusBadge tone="warning"><TriangleAlert className="size-3" aria-hidden />{t("countChanged")}</StatusBadge> : null}
                  </span>
                </div>
                <dl className="grid grid-cols-3 gap-2 text-sm">
                  <div><dt className="text-xs text-muted-foreground">{t("expectedCash")}</dt><dd><Amount value={r.expected} /></dd></div>
                  <div><dt className="text-xs text-muted-foreground">{t("countedCash")}</dt><dd><Amount value={r.counted} /></dd></div>
                  <div>
                    <dt className="text-xs text-muted-foreground">{t("difference")}</dt>
                    <dd className={r.difference === "0.00" ? "" : "font-semibold text-destructive"}>
                      {r.difference === "0.00" ? t("noDifference") : <><Amount value={r.difference.replace(/^-/u, "")} /> {short ? t("short") : t("extra")}</>}
                    </dd>
                  </div>
                </dl>
                {r.stale && r.expectedNow ? <p className="text-sm text-warning-foreground dark:text-warning">{t("changedNow")} <Amount value={r.expectedNow} /></p> : null}
                {r.explanation ? <p className="text-sm"><span className="text-muted-foreground">{t("explanation")}: </span>{r.explanation}</p> : null}
                {r.notes ? <p className="text-sm"><span className="text-muted-foreground">{t("notes")}: </span>{r.notes}</p> : null}
                {r.documents ? <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><FileText className="size-4" aria-hidden />{t("photos", { count: r.documents })}</p> : null}
                <ul className="grid gap-0.5 text-xs text-muted-foreground">
                  <li>{t("countedBy", { name: r.submittedBy, at: formatDateTime(r.submittedAt) })}</li>
                  {r.reviewedBy && r.reviewedAt ? <li>{t("reviewedBy", { name: r.reviewedBy, at: formatDateTime(r.reviewedAt) })}</li> : null}
                  {r.reopenedBy && r.reopenedAt ? <li>{t("reopenedBy", { name: r.reopenedBy, at: formatDateTime(r.reopenedAt), reason: r.reopenReason ?? "" })}</li> : null}
                </ul>
                {d.canReview && r.status !== "REOPENED" ? (
                  <CloseActions id={r.id} canReviewThis={r.status === "SUBMITTED" && !r.stale && r.submittedById !== d.userId} canReopen />
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export default async function DayClosesPage({ params, searchParams }: PageProps<"/[locale]/rojmel/closes">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} searchParams={searchParams} />
    </Suspense>
  );
}

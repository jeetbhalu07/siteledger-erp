import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CheckCircle2, FileBarChart, XCircle } from "lucide-react";
import type { Locale } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { can } from "@/server/authz/authorize";
import { reportQueries, today } from "@/features/accounting/queries";
import { REPORTS } from "@/features/accounting/reports";
import { PageHeader } from "@/components/app/page-header";
import { ActivationNotice } from "@/components/app/activation-notice";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatBusinessDate } from "@/lib/dates";

export async function generateMetadata({ params }: PageProps<"/[locale]/reports">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "reports" });
  return { title: t("title") };
}

async function Content({ locale }: { locale: Locale }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "reports.finance.read");
  const advanced = ctx.uiMode === "advanced";
  const asOf = today();
  const [status, checks, t, ta] = await Promise.all([
    reportQueries.status(ctx), advanced ? reportQueries.checks(ctx, asOf) : Promise.resolve(null), getTranslations("reports"), getTranslations("acct"),
  ]);
  const list = REPORTS.filter((r) => advanced || !r.advanced);
  return (
    <div className="grid gap-5">
      <PageHeader title={t("title")} description={t("intro")} />
      {!status.activated ? <ActivationNotice canSetup={can(ctx.auth, "business.setup")}>{t("notActive")}</ActivationNotice> : null}
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((r) => (
          <li key={r.key}>
            <Link href={`/reports/${r.key}`} className="block h-full rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
              <Card className="h-full gap-2 py-4 transition-colors hover:bg-muted/40">
                <CardHeader className="px-4">
                  <CardTitle className="flex items-center gap-2 text-base"><FileBarChart className="size-4 text-muted-foreground" aria-hidden />{r.advanced ? ta(`report_${r.msg}` as never) : t(`report_${r.msg}` as never)}</CardTitle>
                  <CardDescription>{r.advanced ? ta(`reportDesc_${r.msg}` as never) : t(`reportDesc_${r.msg}` as never)}</CardDescription>
                </CardHeader>
              </Card>
            </Link>
          </li>
        ))}
      </ul>
      {checks ? (
        <section aria-labelledby="checks" className="grid gap-2 rounded-xl border p-4">
          <h2 id="checks" className="font-medium">{ta("checksTitle", { date: formatBusinessDate(asOf) })}</h2>
          <p className="text-sm text-muted-foreground">{ta("checksIntro")}</p>
          <ul className="grid gap-1.5">
            {checks.map((c) => (
              <li key={c.key} className="flex items-start gap-2 text-sm">
                {c.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden /> : <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />}
                <span>{ta(`check_${c.key}` as never)} — {c.ok ? ta("checkOk") : ta("checkFailed", { expected: c.expected, actual: c.actual })}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <p className="text-xs text-muted-foreground">{t("scopeNote")}</p>
    </div>
  );
}

export default async function ReportsPage({ params }: PageProps<"/[locale]/reports">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} />
    </Suspense>
  );
}

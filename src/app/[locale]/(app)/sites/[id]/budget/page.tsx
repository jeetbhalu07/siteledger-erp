import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { AppError } from "@/server/authz/errors";
import { siteBudgetData } from "@/features/budgets/queries";
import { PageHeader } from "@/components/app/page-header";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { Button } from "@/components/ui/button";
import { BudgetView } from "./budget-view";

export async function generateMetadata({ params }: PageProps<"/[locale]/sites/[id]/budget">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "budgets" });
  return { title: t("title") };
}

async function Content({ locale, id }: { locale: Locale; id: string }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "budget.read");
  if (!/^[0-9a-f-]{36}$/iu.test(id)) notFound();
  const data = await siteBudgetData(ctx, id).catch((e) => { if (e instanceof AppError && e.code === "NOT_FOUND") notFound(); throw e; });
  const t = await getTranslations("budgets");
  const name = locale === "gu" && data.site.nameGu ? data.site.nameGu : data.site.name;
  return (
    <div className="grid grid-cols-1 gap-5">
      <PageHeader title={t("title")} description={`${data.site.code} · ${name}`}
        actions={<Button asChild variant="ghost"><Link href={`/sites/${id}`}>{t("backToSite")}</Link></Button>} />
      <BudgetView data={data} />
    </div>
  );
}

export default async function SiteBudgetPage({ params }: PageProps<"/[locale]/sites/[id]/budget">) {
  const { locale, id } = (await params) as { locale: Locale; id: string };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} id={id} />
    </Suspense>
  );
}

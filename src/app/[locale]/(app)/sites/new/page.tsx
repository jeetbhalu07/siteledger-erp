import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { siteFormOptions, suggestSiteCode } from "@/features/sites/queries";
import { PageHeader } from "@/components/app/page-header";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { SiteForm } from "../site-form";

export async function generateMetadata({ params }: PageProps<"/[locale]/sites/new">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "sites" });
  return { title: t("new") };
}

async function Content({ locale }: { locale: Locale }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "site.create");
  const [opts, code, t] = await Promise.all([siteFormOptions(ctx), suggestSiteCode(ctx), getTranslations("sites")]);
  return (
    <div className="mx-auto grid w-full max-w-3xl grid-cols-1 gap-5">
      <PageHeader title={t("new")} description={t("newIntro")} />
      <SiteForm initial={{ code, name: "" }} clients={opts.clients} supervisors={opts.supervisors} />
    </div>
  );
}

export default async function NewSitePage({ params }: PageProps<"/[locale]/sites/new">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} />
    </Suspense>
  );
}

import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { categoriesData } from "@/features/categories/queries";
import { PageHeader } from "@/components/app/page-header";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { CategoriesView } from "./categories-view";

export async function generateMetadata({ params }: PageProps<"/[locale]/settings/categories">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "categories" });
  return { title: t("title") };
}

async function Content({ locale }: { locale: Locale }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "category.manage");
  const [data, t] = await Promise.all([categoriesData(ctx, { q: "", direction: "", status: "" }), getTranslations("categories")]);
  return (
    <div className="grid grid-cols-1 gap-5">
      <PageHeader title={t("title")} description={t("description")} />
      <CategoriesView data={data} />
    </div>
  );
}

export default async function CategoriesPage({ params }: PageProps<"/[locale]/settings/categories">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} />
    </Suspense>
  );
}

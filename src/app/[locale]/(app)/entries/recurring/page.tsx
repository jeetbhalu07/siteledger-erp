import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { recurringData } from "@/features/recurring/queries";
import { PageHeader } from "@/components/app/page-header";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { RecurringView } from "./recurring-view";

export async function generateMetadata({ params }: PageProps<"/[locale]/entries/recurring">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "recurring" });
  return { title: t("title") };
}

async function Content({ locale }: { locale: Locale }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "recurring.manage");
  const [data, t] = await Promise.all([recurringData(ctx), getTranslations("recurring")]);
  return (
    <div className="mx-auto grid w-full max-w-4xl grid-cols-1 gap-5">
      <PageHeader title={t("title")} description={t("description")} />
      <RecurringView data={data} />
    </div>
  );
}

export default async function RecurringPage({ params }: PageProps<"/[locale]/entries/recurring">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} />
    </Suspense>
  );
}

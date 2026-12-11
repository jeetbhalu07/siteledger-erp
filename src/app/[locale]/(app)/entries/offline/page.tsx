import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { requirePageContext } from "@/server/auth/guards";
import { PageHeader } from "@/components/app/page-header";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { OfflineQueue } from "./offline-queue";

export async function generateMetadata({ params }: PageProps<"/[locale]/entries/offline">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "offline" });
  return { title: t("title") };
}

/**
 * Entries saved on this device (Package 5). The list itself lives in the browser (IndexedDB) and is shown only for
 * the signed-in person and organization; everything sent is checked again by the office.
 */
async function Content({ locale }: { locale: Locale }) {
  await requirePageContext(locale);
  const t = await getTranslations("offline");
  return (
    <div className="mx-auto grid w-full max-w-2xl grid-cols-1 gap-5">
      <PageHeader title={t("title")} description={t("description")} />
      <OfflineQueue />
    </div>
  );
}

export default async function OfflinePage({ params }: PageProps<"/[locale]/entries/offline">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} />
    </Suspense>
  );
}

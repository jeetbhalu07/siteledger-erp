import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { BrandMark } from "@/components/app/brand";
import { LanguageMenu, ThemeMenu } from "@/components/app/preference-controls";
import { OfflineHome } from "./offline-home";

export async function generateMetadata({ params }: PageProps<"/[locale]/offline">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "offline" });
  return { title: t("pageTitle") };
}

/**
 * The page the service worker shows when there is no connection (Package 5, ADR-0041). It is public and the same for
 * everyone: the service worker fetches it without cookies, so it can hold no personal data. Anything personal is read
 * in the browser from this device's own storage, and only when the person marked the device as their own.
 */
export default async function OfflinePage({ params }: PageProps<"/[locale]/offline">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  const t = await getTranslations("common");
  return (
    <div className="flex min-h-dvh flex-col bg-muted/40">
      <header className="flex items-center justify-between p-4">
        <div className="flex items-center gap-2 font-semibold">
          <BrandMark />
          <span>{t("appName")}</span>
        </div>
        <div className="flex items-center gap-1">
          <LanguageMenu />
          <ThemeMenu />
        </div>
      </header>
      <main id="main" className="mx-auto grid w-full max-w-2xl gap-5 px-4 pt-2 pb-16">
        <OfflineHome />
      </main>
    </div>
  );
}

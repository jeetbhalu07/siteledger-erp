import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { BrandMark } from "@/components/app/brand";
import { LanguageMenu, ThemeMenu } from "@/components/app/preference-controls";
import { Skeleton } from "@/components/ui/skeleton";
import { StepUpProvider } from "@/components/app/step-up";
import { requirePageContext } from "@/server/auth/guards";
import type { Locale } from "@/i18n/routing";
import { SetupFlow } from "./setup-flow";
import { SignOutButton } from "@/components/app/sign-out-button";

export async function generateMetadata({ params }: PageProps<"/[locale]/setup">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "setup" });
  return { title: t("title") };
}

async function SetupContent({ locale }: { locale: Locale }) {
  const ctx = await requirePageContext(locale, { allowSetup: true });
  return (
    <StepUpProvider totpEnabled={ctx.session.user.totpEnabled}>
      <SetupFlow mustChangePassword={ctx.session.user.mustChangePassword} mfaRequired={ctx.mfaSetupRequired} />
    </StepUpProvider>
  );
}

export default async function SetupPage({ params }: PageProps<"/[locale]/setup">) {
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
          <SignOutButton />
        </div>
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pt-4 pb-16">
        <Suspense fallback={<Skeleton className="h-96 w-full max-w-xl rounded-xl" />}>
          <SetupContent locale={locale} />
        </Suspense>
      </main>
    </div>
  );
}

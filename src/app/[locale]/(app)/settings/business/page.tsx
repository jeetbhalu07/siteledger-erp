import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { getBusinessSetup } from "@/features/business/queries";
import { SETUP_STEPS, type SetupStep } from "@/modules/setup/service";
import { PageHeader } from "@/components/app/page-header";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { SetupWizard } from "./setup-wizard";

export async function generateMetadata({ params }: PageProps<"/[locale]/settings/business">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "business" });
  return { title: t("title") };
}

async function Content({ locale, searchParams }: { locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "business.setup");
  const [data, sp, t] = await Promise.all([getBusinessSetup(ctx), searchParams, getTranslations("business")]);
  const requested = typeof sp.step === "string" ? sp.step : "";
  // Resume where the user left off: the first required step that is not done.
  const firstOpen = SETUP_STEPS.find((s) => data.status.steps[s].blocksActivation) ?? "review";
  const step: SetupStep = (SETUP_STEPS as readonly string[]).includes(requested) ? (requested as SetupStep) : firstOpen;
  const perms = [...ctx.auth.permissions];
  return (
    <div className="grid gap-6">
      <PageHeader title={t("title")} description={t("intro")} />
      <SetupWizard data={data} step={step} permissions={perms} />
    </div>
  );
}

export default async function BusinessSetupPage({ params, searchParams }: PageProps<"/[locale]/settings/business">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} searchParams={searchParams} />
    </Suspense>
  );
}

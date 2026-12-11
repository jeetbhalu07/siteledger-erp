import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { approvalRulesData } from "@/features/approvals/queries";
import { PageHeader } from "@/components/app/page-header";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { RulesView } from "./rules-view";

export async function generateMetadata({ params }: PageProps<"/[locale]/settings/approvals">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "approvalRules" });
  return { title: t("title") };
}

async function Content({ locale }: { locale: Locale }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "approval.rules.manage");
  const [data, t] = await Promise.all([approvalRulesData(ctx), getTranslations("approvalRules")]);
  return (
    <div className="mx-auto grid w-full max-w-4xl grid-cols-1 gap-5">
      <PageHeader title={t("title")} description={t("description")} />
      <RulesView data={data} />
    </div>
  );
}

export default async function ApprovalRulesPage({ params }: PageProps<"/[locale]/settings/approvals">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} />
    </Suspense>
  );
}

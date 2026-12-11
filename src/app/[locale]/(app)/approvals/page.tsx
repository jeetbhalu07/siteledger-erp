import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { can } from "@/server/authz/authorize";
import { pendingApprovals } from "@/features/approvals/queries";
import { PageHeader } from "@/components/app/page-header";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { ApprovalsView } from "./approvals-view";

export async function generateMetadata({ params }: PageProps<"/[locale]/approvals">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "approvals" });
  return { title: t("title") };
}

async function Content({ locale }: { locale: Locale }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "voucher.approve");
  const [items, t] = await Promise.all([pendingApprovals(ctx), getTranslations("approvals")]);
  return (
    <div className="mx-auto grid w-full max-w-4xl grid-cols-1 gap-5">
      <PageHeader title={t("title")} description={t("description")} />
      <ApprovalsView items={items} canPost={can(ctx.auth, "voucher.post")} />
    </div>
  );
}

export default async function ApprovalsPage({ params }: PageProps<"/[locale]/approvals">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} />
    </Suspense>
  );
}

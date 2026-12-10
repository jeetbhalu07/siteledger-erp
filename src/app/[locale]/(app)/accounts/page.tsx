import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ListTree } from "lucide-react";
import type { Locale } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { can } from "@/server/authz/authorize";
import { accountsData } from "@/features/accounting/queries";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/empty-state";
import { StatusBadge } from "@/components/app/status-badge";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { Button } from "@/components/ui/button";
import { formatBusinessDate } from "@/lib/dates";
import { AccountsView } from "./accounts-view";

export async function generateMetadata({ params }: PageProps<"/[locale]/accounts">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "accounts" });
  return { title: t("title") };
}

async function Content({ locale }: { locale: Locale }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "coa.read");
  const [data, t, tb] = await Promise.all([accountsData(ctx), getTranslations("accounts"), getTranslations("business")]);
  return (
    <div className="grid grid-cols-1 gap-5">
      <PageHeader title={t("title")} description={t("intro")} />
      {data.template ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm">
          {data.approval ? (
            <StatusBadge tone="success">{t("caReviewed", { name: data.approval.approvedByName, date: formatBusinessDate(data.approval.approvedOn) })}</StatusBadge>
          ) : (
            <StatusBadge tone="warning">{t("awaitingCa")}</StatusBadge>
          )}
          <span className="text-muted-foreground">{t("templateNote", { template: tb(`structure_${data.template.templateKey}` as never), version: data.template.templateVersion })}</span>
        </div>
      ) : null}
      {data.accounts.length === 0 ? (
        <EmptyState icon={ListTree} title={t("empty")}>
          {can(ctx.auth, "business.setup") ? <Button asChild variant="outline"><Link href="/settings/business?step=accounts">{t("openSetup")}</Link></Button> : null}
        </EmptyState>
      ) : (
        <AccountsView
          accounts={data.accounts}
          canManage={can(ctx.auth, "coa.manage")}
          canSeeHistory={can(ctx.auth, "reports.finance.read")}
          advanced={ctx.uiMode === "advanced"}
        />
      )}
    </div>
  );
}

export default async function AccountsPage({ params }: PageProps<"/[locale]/accounts">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} />
    </Suspense>
  );
}

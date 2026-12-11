import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowLeftRight } from "lucide-react";
import type { Locale } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { can } from "@/server/authz/authorize";
import { quickEntryData } from "@/features/accounting/quick";
import { PageHeader } from "@/components/app/page-header";
import { ActivationNotice } from "@/components/app/activation-notice";
import { EmptyState } from "@/components/app/empty-state";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { Button } from "@/components/ui/button";
import { QuickEntry } from "./quick-entry";

export async function generateMetadata({ params }: PageProps<"/[locale]/entries/quick">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "quick" });
  return { title: t("title") };
}

async function Content({ locale, searchParams }: { locale: Locale; searchParams: PageProps<"/[locale]/entries/quick">["searchParams"] }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "voucher.create");
  const sp = await searchParams;
  const repeatId = typeof sp.repeat === "string" && /^[0-9a-f-]{36}$/iu.test(sp.repeat) ? sp.repeat : null;
  const uuid = (v: unknown) => (typeof v === "string" && /^[0-9a-f-]{36}$/iu.test(v) ? v : null);
  const [data, t, te] = await Promise.all([quickEntryData(ctx, { repeatId, from: uuid(sp.from), to: uuid(sp.to) }), getTranslations("quick"), getTranslations("entries")]);
  const kind = sp.kind === "IN" || sp.kind === "TRANSFER" ? sp.kind : "OUT";

  if (!data.money.length) {
    return (
      <div className="grid grid-cols-1 gap-5">
        <PageHeader title={t("title")} />
        {!data.activated ? <ActivationNotice canSetup={can(ctx.auth, "business.setup")} /> : null}
        <EmptyState icon={ArrowLeftRight} title={te("needsMoneyAccount")}>
          {can(ctx.auth, "cashbank.manage") ? <Button asChild variant="outline"><Link href="/money">{te("openMoney")}</Link></Button> : null}
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="mx-auto grid w-full max-w-2xl grid-cols-1 gap-5">
      <PageHeader title={t("title")} description={t("description")}
        actions={<Button asChild variant="ghost"><Link href="/entries/new">{t("otherKinds")}</Link></Button>} />
      {!data.activated ? <ActivationNotice canSetup={can(ctx.auth, "business.setup")}>{te("notActiveDrafts")}</ActivationNotice> : null}
      <QuickEntry key={data.repeat?.id ?? "new"} data={data} initialKind={kind} />
    </div>
  );
}

export default async function QuickEntryPage({ params, searchParams }: PageProps<"/[locale]/entries/quick">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} searchParams={searchParams} />
    </Suspense>
  );
}

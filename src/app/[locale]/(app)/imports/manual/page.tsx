import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { importsData } from "@/features/accounting/queries";
import { IMPORT_FIELDS } from "@/modules/imports/spec";
import { PageHeader } from "@/components/app/page-header";
import { AdvancedOnly } from "@/components/app/advanced-only";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { ManualForm } from "./manual-form";

export async function generateMetadata({ params }: PageProps<"/[locale]/imports/manual">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "imports" });
  return { title: t("manualTitle") };
}

async function Content({ locale }: { locale: Locale }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "import.run");
  const t = await getTranslations("imports");
  if (ctx.uiMode !== "advanced") return <AdvancedOnly title={t("manualTitle")} />;
  const [data, tb] = await Promise.all([importsData(ctx), getTranslations("business")]);
  const fields = Object.fromEntries(Object.entries(IMPORT_FIELDS).map(([k, list]) => [k, list.map((f) => ({ key: f.key, required: f.required }))])) as Record<keyof typeof IMPORT_FIELDS, { key: string; required: boolean }[]>;
  return (
    <div className="grid grid-cols-1 gap-5">
      <PageHeader title={t("manualTitle")} description={t("manualIntro")} />
      <ManualForm sources={data.sources.map((s) => ({ id: s.id, label: `${s.name} · ${tb(`source_${s.kind}` as never)}` }))} fields={fields} />
    </div>
  );
}

export default async function ManualImportPage({ params }: PageProps<"/[locale]/imports/manual">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} />
    </Suspense>
  );
}

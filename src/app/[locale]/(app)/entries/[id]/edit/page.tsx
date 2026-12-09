import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { entryFormData, getEntry } from "@/features/accounting/queries";
import { PageHeader } from "@/components/app/page-header";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { EntryForm } from "../../entry-form";

export async function generateMetadata({ params }: PageProps<"/[locale]/entries/[id]/edit">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "entries" });
  return { title: t("editTitle") };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

/** Only drafts can be changed; recorded entries are corrected by undoing them and making a new entry. */
async function Content({ locale, id }: { locale: Locale; id: string }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "voucher.create");
  if (!UUID.test(id)) notFound();
  const [v, data, t] = await Promise.all([getEntry(ctx, id), entryFormData(ctx), getTranslations("entries")]);
  if (!v || v.status !== "DRAFT" || !v.editableIntent || !v.payload) notFound();
  if (v.intent === "MANUAL_JOURNAL" && ctx.uiMode !== "advanced") notFound();
  return (
    <div className="mx-auto grid w-full max-w-2xl gap-5">
      <PageHeader title={t("editTitle")} description={t(`intent_${v.intent}` as never)} />
      <EntryForm data={data} intent={v.intent} advanced={ctx.uiMode === "advanced"} edit={{ id: v.id, version: v.version, payload: v.payload as Record<string, unknown> }} />
    </div>
  );
}

export default async function EditEntryPage({ params }: PageProps<"/[locale]/entries/[id]/edit">) {
  const { locale, id } = (await params) as { locale: Locale; id: string };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} id={id} />
    </Suspense>
  );
}

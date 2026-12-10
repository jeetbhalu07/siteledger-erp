import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { AppError } from "@/server/authz/errors";
import { getSite, siteFormOptions } from "@/features/sites/queries";
import { PageHeader } from "@/components/app/page-header";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { SiteForm } from "../../site-form";

export async function generateMetadata({ params }: PageProps<"/[locale]/sites/[id]/edit">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "sites" });
  return { title: t("edit") };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

async function Content({ locale, id }: { locale: Locale; id: string }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "site.manage");
  if (!UUID.test(id)) notFound();
  const s = await getSite(ctx, id).catch((e) => { if (e instanceof AppError && e.code === "NOT_FOUND") notFound(); throw e; });
  const [opts, t] = await Promise.all([siteFormOptions(ctx), getTranslations("sites")]);
  // A client that has since become inactive stays selectable on its own site.
  const clients = s.client && !opts.clients.some((c) => c.id === s.client!.id) ? [s.client, ...opts.clients] : opts.clients;
  return (
    <div className="mx-auto grid w-full max-w-3xl grid-cols-1 gap-5">
      <PageHeader title={t("edit")} description={`${s.code} · ${locale === "gu" && s.nameGu ? s.nameGu : s.name}`} />
      <SiteForm initial={s.form} edit={{ id: s.id, version: s.version }} clients={clients} supervisors={opts.supervisors} />
    </div>
  );
}

export default async function EditSitePage({ params }: PageProps<"/[locale]/sites/[id]/edit">) {
  const { locale, id } = (await params) as { locale: Locale; id: string };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} id={id} />
    </Suspense>
  );
}

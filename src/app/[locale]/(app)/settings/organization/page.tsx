import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { getOrganization } from "@/features/organization/queries";
import { PageHeader } from "@/components/app/page-header";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { OrganizationForm } from "./organization-form";
import { LogoUploader } from "./logo-uploader";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export async function generateMetadata({ params }: PageProps<"/[locale]/settings/organization">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "organization" });
  return { title: t("title") };
}

async function Content({ locale }: { locale: Locale }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "org.settings.manage");
  const org = await getOrganization(ctx);
  const t = await getTranslations("organization");
  return (
    <div className="grid gap-6">
      <PageHeader title={t("title")} />
      <Card>
        <CardContent className="pt-6">
          <OrganizationForm initial={{ name: org.name, nameGu: org.nameGu ?? "", defaultLocale: org.defaultLocale as Locale }} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("logo")}</CardTitle>
          <CardDescription>{t("logoHelp")}</CardDescription>
        </CardHeader>
        <CardContent>
          <LogoUploader logoId={org.logoAttachmentId} />
        </CardContent>
      </Card>
    </div>
  );
}

export default async function OrganizationPage({ params }: PageProps<"/[locale]/settings/organization">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} />
    </Suspense>
  );
}

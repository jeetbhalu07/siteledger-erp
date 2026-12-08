import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { requirePageContext } from "@/server/auth/guards";
import { getMySecurity, listMySessions } from "@/features/account/queries";
import { PageHeader } from "@/components/app/page-header";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { SecurityPanels } from "./security-panels";

export async function generateMetadata({ params }: PageProps<"/[locale]/account/security">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "security" });
  return { title: t("title") };
}

async function Content({ locale }: { locale: Locale }) {
  const ctx = await requirePageContext(locale);
  const t = await getTranslations("security");
  const [security, sessions] = await Promise.all([getMySecurity(ctx), listMySessions(ctx)]);
  return (
    <div className="grid gap-6">
      <PageHeader title={t("title")} />
      <SecurityPanels
        totpEnabled={security.totpEnabled}
        recoveryCodesLeft={security.recoveryCodesLeft}
        mfaRequiredByRole={ctx.mfaRequired}
        passwordChangedAt={security.passwordChangedAt.toISOString()}
        currentSessionId={ctx.auth.sessionId}
        sessions={sessions.map((s) => ({ id: s.id, createdAt: s.createdAt.toISOString(), lastSeenAt: s.lastSeenAt.toISOString(), userAgent: s.userAgent }))}
      />
    </div>
  );
}

export default async function SecurityPage({ params }: PageProps<"/[locale]/account/security">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} />
    </Suspense>
  );
}

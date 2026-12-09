import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowRight, Building2, History, ShieldAlert, ShieldCheck, Users } from "lucide-react";
import type { Locale } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { requirePageContext } from "@/server/auth/guards";
import { can } from "@/server/authz/authorize";
import { getActivityLabel } from "@/server/i18n";
import { listMyRecentActivity } from "@/features/audit/queries";
import { getMySecurity } from "@/features/account/queries";
import { countActiveMembers } from "@/features/users/queries";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/app/page-header";
import { StatusBadge } from "@/components/app/status-badge";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { formatDateTime } from "@/lib/dates";

export async function generateMetadata({ params }: PageProps<"/[locale]">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "nav" });
  return { title: t("home") };
}

async function HomeContent({ locale }: { locale: Locale }) {
  const ctx = await requirePageContext(locale);
  const t = await getTranslations();
  const label = await getActivityLabel();
  const canUsers = can(ctx.auth, "users.read");
  const [security, activity, team] = await Promise.all([
    getMySecurity(ctx),
    listMyRecentActivity(ctx, 6),
    canUsers ? countActiveMembers(ctx) : Promise.resolve(null),
  ]);
  const orgName = locale === "gu" && ctx.org.nameGu ? ctx.org.nameGu : ctx.org.name;

  return (
    <div className="grid gap-6">
      <PageHeader title={t("home.greeting", { name: ctx.session.user.name.split(" ")[0] ?? "" })} description={orgName} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardDescription className="flex items-center gap-2">
              <Building2 className="size-4" aria-hidden />
              {t("home.organization")}
            </CardDescription>
            <CardTitle className="text-lg">{orgName}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2">
            <span className="text-xs text-muted-foreground">{t("home.yourRoles")}</span>
            <div className="flex flex-wrap gap-1.5">
              {ctx.roles.map((r) => (
                <Badge key={r.key} variant="secondary">
                  {locale === "gu" && r.nameGu ? r.nameGu : r.name}
                </Badge>
              ))}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription className="flex items-center gap-2">
              {security.totpEnabled ? <ShieldCheck className="size-4" aria-hidden /> : <ShieldAlert className="size-4" aria-hidden />}
              {t("home.accountSecurity")}
            </CardDescription>
            <CardTitle className="text-lg">
              <StatusBadge tone={security.totpEnabled ? "success" : "warning"}>
                {security.totpEnabled ? t("home.mfaOn") : t("home.mfaOff")}
              </StatusBadge>
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm">
            <p className="text-muted-foreground">
              {t("home.lastSignIn")}:{" "}
              <span className="tabular text-foreground">{security.lastLoginAt ? formatDateTime(security.lastLoginAt) : t("common.never")}</span>
            </p>
            <Button asChild variant="outline" size="sm" className="w-fit">
              <Link href="/account/security">
                {t("home.manageSecurity")} <ArrowRight />
              </Link>
            </Button>
          </CardContent>
        </Card>
        {team !== null ? (
          <Card>
            <CardHeader>
              <CardDescription className="flex items-center gap-2">
                <Users className="size-4" aria-hidden />
                {t("home.teamTitle")}
              </CardDescription>
              <CardTitle className="text-lg tabular">{t("home.teamCount", { count: team })}</CardTitle>
            </CardHeader>
            <CardContent>
              <Button asChild variant="outline" size="sm">
                <Link href="/settings/users">
                  {t("home.manageUsers")} <ArrowRight />
                </Link>
              </Button>
            </CardContent>
          </Card>
        ) : null}
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <History className="size-4 text-muted-foreground" aria-hidden />
            {t("home.recentActivity")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {activity.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("home.noActivity")}</p>
          ) : (
            <ul className="divide-y">
              {activity.map((a) => (
                <li key={a.seq.toString()} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span className="truncate">{label(a.action)}</span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular">{formatDateTime(a.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default async function HomePage({ params }: PageProps<"/[locale]">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <HomeContent locale={locale} />
    </Suspense>
  );
}

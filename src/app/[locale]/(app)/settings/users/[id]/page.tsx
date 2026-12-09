import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { can } from "@/server/authz/authorize";
import { getMember, listAssignableRoles, listSitesForAccess } from "@/features/users/queries";
import { PageHeader } from "@/components/app/page-header";
import { StatusBadge } from "@/components/app/status-badge";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/dates";
import { MemberEditor } from "./member-editor";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

export async function generateMetadata({ params }: PageProps<"/[locale]/settings/users/[id]">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "users" });
  return { title: t("details") };
}

async function Content({ locale, id }: { locale: Locale; id: string }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "users.read");
  if (!UUID.test(id)) notFound();
  const member = await getMember(ctx, id);
  if (!member) notFound();
  const canManage = can(ctx.auth, "users.manage");
  const [roles, sites] = canManage ? await Promise.all([listAssignableRoles(ctx), listSitesForAccess(ctx)]) : [[], []];
  const t = await getTranslations();
  const isSelf = member.user.id === ctx.auth.userId;

  const facts: [string, React.ReactNode][] = [
    [t("users.email"), member.user.email],
    [t("users.phone"), member.user.phone ?? "—"],
    [t("users.lastSignIn"), member.user.lastLoginAt ? formatDateTime(member.user.lastLoginAt) : t("common.never")],
    [t("users.mfa"), member.user.totpEnabledAt ? t("common.yes") : t("common.no")],
  ];

  return (
    <div className="grid gap-6">
      <PageHeader
        title={member.user.name}
        actions={<StatusBadge tone={member.isActive ? "success" : "neutral"}>{member.isActive ? t("common.active") : t("common.inactive")}</StatusBadge>}
      />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("users.details")}</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            {facts.map(([k, v]) => (
              <div key={k} className="grid gap-0.5">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="tabular break-all">{v}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
      {canManage && !isSelf ? (
        <MemberEditor
          member={{
            id: member.id,
            name: member.user.name,
            isActive: member.isActive,
            allSites: member.allSites,
            roleKeys: member.roles.map((r) => r.role.key),
            siteIds: member.sites.map((s) => s.siteId),
          }}
          roles={roles.map((r) => ({ key: r.key, name: locale === "gu" && r.nameGu ? r.nameGu : r.name, requiresMfa: r.requiresMfa }))}
          sites={sites}
        />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("users.roles")}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <div className="flex flex-wrap gap-1.5">
              {member.roles.map((r) => (
                <Badge key={r.role.key} variant="secondary">{locale === "gu" && r.role.nameGu ? r.role.nameGu : r.role.name}</Badge>
              ))}
            </div>
            {isSelf && canManage ? <p className="text-sm text-muted-foreground">{t("users.cannotChangeSelf")}</p> : null}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export default async function MemberPage({ params }: PageProps<"/[locale]/settings/users/[id]">) {
  const { locale, id } = (await params) as { locale: Locale; id: string };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} id={id} />
    </Suspense>
  );
}

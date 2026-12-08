import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Check, ShieldCheck } from "lucide-react";
import type { Locale } from "@/i18n/routing";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { ALL_PERMISSIONS } from "@/server/authz/permissions";
import { listRoles } from "@/features/users/queries";
import { PageHeader } from "@/components/app/page-header";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export async function generateMetadata({ params }: PageProps<"/[locale]/settings/roles">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "roles" });
  return { title: t("title") };
}

async function Content({ locale }: { locale: Locale }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "roles.read");
  const roles = await listRoles(ctx);
  const t = await getTranslations();
  const name = (r: { name: string; nameGu: string | null }) => (locale === "gu" && r.nameGu ? r.nameGu : r.name);
  return (
    <div className="grid gap-6">
      <PageHeader title={t("roles.title")} description={t("roles.help")} />
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {roles.map((r) => (
          <div key={r.id} className="grid gap-1 rounded-xl border bg-card p-3">
            <div className="flex items-center gap-2">
              <span className="font-medium">{name(r)}</span>
              {r.isSystem ? <Badge variant="outline" className="font-normal">{t("roles.system")}</Badge> : null}
            </div>
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <span className="tabular">{t("roles.members", { count: r._count.memberships })}</span>
              {r.requiresMfa ? (
                <span className="flex items-center gap-1">
                  <ShieldCheck className="size-3.5" aria-hidden />
                  {t("roles.mfaRequired")}
                </span>
              ) : null}
            </div>
          </div>
        ))}
      </div>
      <div className="overflow-x-auto rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead className="sticky left-0 min-w-48 bg-muted/40">{t("roles.permission")}</TableHead>
              {roles.map((r) => (
                <TableHead key={r.id} className="min-w-24 text-center whitespace-normal">{name(r)}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {ALL_PERMISSIONS.map((p) => (
              <TableRow key={p}>
                <TableCell className="sticky left-0 bg-background">{t(`permissions.${p.replaceAll(".", "_")}` as never)}</TableCell>
                {roles.map((r) => {
                  const has = r.permissions.some((rp) => rp.permission === p);
                  return (
                    <TableCell key={r.id} className="text-center">
                      {has ? <Check className="mx-auto size-4 text-success" aria-label={t("common.yes")} /> : <span className="text-muted-foreground" aria-label={t("common.no")}>—</span>}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

export default async function RolesPage({ params }: PageProps<"/[locale]/settings/roles">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} />
    </Suspense>
  );
}

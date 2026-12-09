import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Search, Users } from "lucide-react";
import type { Locale } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { can } from "@/server/authz/authorize";
import { listAssignableRoles, listMembers } from "@/features/users/queries";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/empty-state";
import { StatusBadge } from "@/components/app/status-badge";
import { Pager } from "@/components/app/pager";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/dates";
import { CreateUserDialog } from "./create-user-dialog";

export async function generateMetadata({ params }: PageProps<"/[locale]/settings/users">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "users" });
  return { title: t("title") };
}

async function Content({ locale, searchParams }: { locale: Locale; searchParams: PageProps<"/[locale]/settings/users">["searchParams"] }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "users.read");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const page = Math.max(1, Number.parseInt(typeof sp.page === "string" ? sp.page : "1", 10) || 1);
  const canManage = can(ctx.auth, "users.manage");
  const [result, roles] = await Promise.all([listMembers(ctx, { q, page }), canManage ? listAssignableRoles(ctx) : Promise.resolve([])]);
  const t = await getTranslations();
  const roleName = (r: { name: string; nameGu: string | null }) => (locale === "gu" && r.nameGu ? r.nameGu : r.name);
  const hrefFor = (p: number) => `/settings/users?${new URLSearchParams({ ...(q ? { q } : {}), page: String(p) })}`;

  return (
    <div className="grid gap-5">
      <PageHeader
        title={t("users.title")}
        actions={
          canManage ? (
            <CreateUserDialog roles={roles.map((r) => ({ key: r.key, name: roleName(r), requiresMfa: r.requiresMfa }))} openInitially={sp.new === "1"} />
          ) : null
        }
      />
      <form role="search" className="relative max-w-sm">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input name="q" defaultValue={q} placeholder={t("users.searchPlaceholder")} aria-label={t("users.searchPlaceholder")} className="pl-8" type="search" />
      </form>
      {result.rows.length === 0 ? (
        <EmptyState icon={Users} title={t("users.empty")} />
      ) : (
        <>
          {/* Mobile: cards */}
          <ul className="grid grid-cols-1 gap-2 md:hidden">
            {result.rows.map((m) => (
              <li key={m.id} className="min-w-0">
                <Link href={`/settings/users/${m.id}`} className="grid min-w-0 gap-1.5 rounded-xl border bg-card p-3 outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                  <span className="flex min-w-0 items-center justify-between gap-2">
                    <span className="min-w-0 truncate font-medium">{m.user.name}</span>
                    <StatusBadge tone={m.isActive ? "success" : "neutral"}>{m.isActive ? t("common.active") : t("common.inactive")}</StatusBadge>
                  </span>
                  <span className="truncate text-sm text-muted-foreground">{m.user.email}</span>
                  <span className="flex flex-wrap gap-1">
                    {m.roles.map(({ role }) => (
                      <Badge key={role.key} variant="secondary" className="font-normal">{roleName(role)}</Badge>
                    ))}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {/* Desktop: table */}
          <div className="hidden overflow-hidden rounded-xl border md:block">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead>{t("users.name")}</TableHead>
                  <TableHead>{t("users.roles")}</TableHead>
                  <TableHead>{t("users.mfa")}</TableHead>
                  <TableHead>{t("users.lastSignIn")}</TableHead>
                  <TableHead>{t("users.status")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.rows.map((m) => (
                  <TableRow key={m.id} className="relative">
                    <TableCell>
                      <Link href={`/settings/users/${m.id}`} className="grid outline-none after:absolute after:inset-0 focus-visible:underline">
                        <span className="font-medium">{m.user.name}</span>
                        <span className="text-xs text-muted-foreground">{m.user.email}</span>
                      </Link>
                    </TableCell>
                    <TableCell>
                      <span className="flex flex-wrap gap-1">
                        {m.roles.map(({ role }) => (
                          <Badge key={role.key} variant="secondary" className="font-normal">{roleName(role)}</Badge>
                        ))}
                      </span>
                    </TableCell>
                    <TableCell>{m.user.totpEnabledAt ? <StatusBadge tone="success">{t("common.yes")}</StatusBadge> : <StatusBadge tone="neutral">{t("common.no")}</StatusBadge>}</TableCell>
                    <TableCell className="text-sm text-muted-foreground tabular">{m.user.lastLoginAt ? formatDateTime(m.user.lastLoginAt) : t("common.never")}</TableCell>
                    <TableCell>
                      <StatusBadge tone={m.isActive ? "success" : "neutral"}>{m.isActive ? t("common.active") : t("common.inactive")}</StatusBadge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
      <Pager page={result.page} pages={result.pages} total={result.total} hrefFor={hrefFor} />
    </div>
  );
}

export default async function UsersPage({ params, searchParams }: PageProps<"/[locale]/settings/users">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} searchParams={searchParams} />
    </Suspense>
  );
}

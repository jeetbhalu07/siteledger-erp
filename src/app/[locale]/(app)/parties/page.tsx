import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Contact, Plus } from "lucide-react";
import type { Locale } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { can } from "@/server/authz/authorize";
import { listParties, partyFilters } from "@/features/parties/queries";
import { PARTY_KINDS_PHASE2 } from "@/modules/parties/schemas";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/empty-state";
import { FilterBar, FilterField } from "@/components/app/filter-bar";
import { NativeSelect } from "@/components/app/form-bits";
import { Pager } from "@/components/app/pager";
import { StatusBadge } from "@/components/app/status-badge";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export async function generateMetadata({ params }: PageProps<"/[locale]/parties">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "parties" });
  return { title: t("title") };
}

async function Content({ locale, sp }: { locale: Locale; sp: Record<string, string | string[] | undefined> }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "party.read");
  const f = partyFilters(sp);
  const [data, t] = await Promise.all([listParties(ctx, f), getTranslations("parties")]);
  const name = (p: { name: string; nameGu: string | null }) => (locale === "gu" && p.nameGu ? p.nameGu : p.name);
  const qs = (page: number) => `/parties?${new URLSearchParams({ ...(f.q ? { q: f.q } : {}), ...(f.kind ? { kind: f.kind } : {}), ...(f.status !== "active" ? { status: f.status } : {}), page: String(page) })}`;
  const filtered = !!(f.q || f.kind || f.status !== "active");
  return (
    <div className="grid grid-cols-1 gap-5">
      <PageHeader title={t("title")} description={t("intro")}
        actions={can(ctx.auth, "party.manage") ? <Button asChild className="h-11"><Link href="/parties/new"><Plus className="size-4" aria-hidden />{t("add")}</Link></Button> : null} />
      <FilterBar label={t("filters")}>
        <FilterField id="pq" label={t("search")} wide><Input id="pq" name="q" type="search" defaultValue={f.q} placeholder={t("searchHint")} /></FilterField>
        <FilterField id="pk" label={t("kinds")}>
          <NativeSelect id="pk" name="kind" defaultValue={f.kind}>
            <option value="">{t("allKinds")}</option>
            {PARTY_KINDS_PHASE2.map((k) => <option key={k} value={k}>{t(`kind_${k}`)}</option>)}
          </NativeSelect>
        </FilterField>
        <FilterField id="ps" label={t("status")}>
          <NativeSelect id="ps" name="status" defaultValue={f.status}>
            <option value="active">{t("active")}</option>
            <option value="inactive">{t("inactive")}</option>
            <option value="all">{t("allStatuses")}</option>
          </NativeSelect>
        </FilterField>
      </FilterBar>
      {data.rows.length === 0 ? (
        <EmptyState icon={Contact} title={filtered ? t("noMatch") : t("empty")} />
      ) : (
        <ul className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
          {data.rows.map((p) => (
            <li key={p.id}>
              <Link href={`/parties/${p.id}`} className="flex h-full flex-col gap-2 rounded-lg border p-3 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50">
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0 font-medium break-words">{name(p)}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{p.code}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {p.kinds.map((k) => <StatusBadge key={k} tone="neutral">{t(`kind_${k}` as never)}</StatusBadge>)}
                  {!p.isActive ? <StatusBadge tone="warning">{t("inactive")}</StatusBadge> : null}
                </div>
                <div className="text-sm text-muted-foreground">{[p.phone, p.city].filter(Boolean).join(" · ") || "—"}</div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {data.total > 0 ? <Pager page={f.page} pages={data.pages} total={data.total} hrefFor={qs} /> : null}
    </div>
  );
}

export default async function PartiesPage({ params, searchParams }: PageProps<"/[locale]/parties">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  const sp = await searchParams;
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} sp={sp} />
    </Suspense>
  );
}

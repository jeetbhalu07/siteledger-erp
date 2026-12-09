import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ScrollText } from "lucide-react";
import type { Locale } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { getActivityLabel } from "@/server/i18n";
import { auditFilterSchema } from "@/features/audit/schemas";
import { listAudit, listAuditActions } from "@/features/audit/queries";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/empty-state";
import { Pager } from "@/components/app/pager";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDateTime } from "@/lib/dates";
import { VerifyChainButton } from "./verify-chain-button";

export async function generateMetadata({ params }: PageProps<"/[locale]/settings/audit">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "audit" });
  return { title: t("title") };
}

function Json({ value }: { value: unknown }) {
  if (value == null) return <span className="text-muted-foreground">—</span>;
  return <pre className="max-h-64 overflow-auto rounded-md bg-muted/60 p-2 font-mono text-xs whitespace-pre-wrap break-all">{JSON.stringify(value, null, 2)}</pre>;
}

async function Content({ locale, searchParams }: { locale: Locale; searchParams: PageProps<"/[locale]/settings/audit">["searchParams"] }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "audit.read");
  // The audit log is an advanced tool; in simple mode the page is not offered.
  if (ctx.uiMode !== "advanced") notFound();
  const filter = auditFilterSchema.parse(await searchParams);
  const [result, actions, label, t] = await Promise.all([listAudit(ctx, filter), listAuditActions(ctx), getActivityLabel(), getTranslations()]);
  const base = { ...(filter.action ? { action: filter.action } : {}), ...(filter.from ? { from: filter.from } : {}), ...(filter.to ? { to: filter.to } : {}) };
  const hrefFor = (p: number) => `/settings/audit?${new URLSearchParams({ ...base, page: String(p) })}`;
  const selectClass = "h-10 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-8 dark:bg-input/30";

  return (
    <div className="grid gap-5">
      <PageHeader title={t("audit.title")} description={t("audit.help")} actions={<VerifyChainButton />} />
      <form className="grid gap-3 rounded-xl border bg-card p-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end">
        <div className="grid gap-1.5">
          <Label htmlFor="f-action">{t("audit.action")}</Label>
          <select id="f-action" name="action" defaultValue={filter.action ?? ""} className={selectClass}>
            <option value="">{t("audit.allActions")}</option>
            {actions.map((a) => (
              <option key={a} value={a}>{label(a)}</option>
            ))}
          </select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="f-from">{t("audit.from")}</Label>
          <Input id="f-from" type="date" name="from" defaultValue={filter.from} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="f-to">{t("audit.to")}</Label>
          <Input id="f-to" type="date" name="to" defaultValue={filter.to} />
        </div>
        <div className="flex gap-2">
          <Button type="submit">{t("audit.apply")}</Button>
          <Button asChild variant="ghost">
            <Link href="/settings/audit">{t("audit.reset")}</Link>
          </Button>
        </div>
      </form>
      {result.rows.length === 0 ? (
        <EmptyState icon={ScrollText} title={t("audit.empty")} />
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {result.rows.map((r) => (
            <li key={r.id}>
              <details className="group">
                <summary className="flex cursor-pointer list-none items-center gap-3 px-3 py-2.5 text-sm outline-none hover:bg-muted/40 focus-visible:bg-muted/40 [&::-webkit-details-marker]:hidden">
                  <span className="w-12 shrink-0 font-mono text-xs text-muted-foreground tabular">#{r.seq}</span>
                  <span className="grid min-w-0 flex-1 sm:grid-cols-[1.2fr_1fr] sm:gap-3">
                    <span className="truncate font-medium">{label(r.action)}</span>
                    <span className="truncate text-muted-foreground">{r.actorName ?? t("audit.system")}</span>
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular">{formatDateTime(r.at)}</span>
                </summary>
                <div className="grid gap-3 border-t bg-muted/20 px-3 py-3 text-sm sm:grid-cols-2">
                  <div className="grid gap-1 sm:col-span-2">
                    <span className="text-xs text-muted-foreground">{t("audit.entity")}</span>
                    <span className="font-mono text-xs break-all">{r.entity}{r.entityId ? ` · ${r.entityId}` : ""} · {r.action}{r.ip ? ` · ${t("audit.ip")}: ${r.ip}` : ""}</span>
                  </div>
                  <div className="grid gap-1">
                    <span className="text-xs text-muted-foreground">{t("audit.before")}</span>
                    <Json value={r.before} />
                  </div>
                  <div className="grid gap-1">
                    <span className="text-xs text-muted-foreground">{t("audit.after")}</span>
                    <Json value={r.after} />
                  </div>
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
      <Pager page={result.page} pages={result.pages} total={result.total} hrefFor={hrefFor} />
    </div>
  );
}

export default async function AuditPage({ params, searchParams }: PageProps<"/[locale]/settings/audit">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} searchParams={searchParams} />
    </Suspense>
  );
}

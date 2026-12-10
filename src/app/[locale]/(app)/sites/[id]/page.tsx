import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Pencil, PiggyBank, Plus } from "lucide-react";
import type { Locale } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/authz/errors";
import { getSite } from "@/features/sites/queries";
import { PageHeader } from "@/components/app/page-header";
import { Amount } from "@/components/app/amount";
import { StatusBadge } from "@/components/app/status-badge";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatBusinessDate, formatDateTime, istDateString } from "@/lib/dates";
import { ProgressBar, SiteStatusBadge } from "../site-bits";
import { ChangeOrderDialog, DecideChangeOrder, MilestoneDialog, ProgressDialog, StatusDialog } from "./site-dialogs";
import { SiteFiles } from "./site-files";

export async function generateMetadata({ params }: PageProps<"/[locale]/sites/[id]">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "sites" });
  return { title: t("title") };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

async function Content({ locale, id }: { locale: Locale; id: string }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "site.read");
  if (!UUID.test(id)) notFound();
  const s = await getSite(ctx, id).catch((e) => { if (e instanceof AppError && e.code === "NOT_FOUND") notFound(); throw e; });
  const t = await getTranslations("sites");
  const manage = can(ctx.auth, "site.manage");
  const progress = can(ctx.auth, "site.progress");
  const today = istDateString(new Date());
  const nm = (o: { name: string; nameGu: string | null }) => (locale === "gu" && o.nameGu ? o.nameGu : o.name);
  const d = (v: string) => (v ? formatBusinessDate(v) : "—");
  const row = (label: string, value: React.ReactNode) => (
    <div className="grid gap-0.5"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="break-words">{value || "—"}</dd></div>
  );
  return (
    <div className="grid grid-cols-1 gap-5">
      <PageHeader title={nm(s)} description={s.code}
        actions={
          <>
            {manage ? <StatusDialog siteId={s.id} version={s.version} from={s.status} next={s.nextStatuses} today={today} /> : null}
            {manage ? <Button asChild variant="outline" className="h-11"><Link href={`/sites/${s.id}/edit`}><Pencil className="size-4" aria-hidden />{t("edit")}</Link></Button> : null}
            {can(ctx.auth, "budget.read") ? <Button asChild variant="outline" className="h-11"><Link href={`/sites/${s.id}/budget`}><PiggyBank className="size-4" aria-hidden />{t("budget")}</Link></Button> : null}
            {progress ? <ProgressDialog siteId={s.id} today={today} current={s.progressPct} /> : null}
          </>
        } />
      <div className="flex flex-wrap items-center gap-3">
        <SiteStatusBadge status={s.status} label={t(`status_${s.status}`)} />
        <div className="min-w-48 flex-1"><ProgressBar value={s.progressPct} label={t("progressValue", { pct: s.progressPct })} /></div>
      </div>
      <Tabs defaultValue="overview" className="grid grid-cols-1 gap-4">
        <TabsList className="w-full justify-start overflow-x-auto">
          <TabsTrigger value="overview">{t("tab_overview")}</TabsTrigger>
          <TabsTrigger value="work">{t("tab_work")}</TabsTrigger>
          <TabsTrigger value="files">{t("tab_files")}</TabsTrigger>
          <TabsTrigger value="history">{t("tab_history")}</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader><CardTitle className="text-base">{t("basic")}</CardTitle></CardHeader>
            <CardContent>
              <dl className="grid gap-4 text-sm sm:grid-cols-2">
                {row(t("client"), s.client ? <Link className="underline underline-offset-4" href={`/parties/${s.client.id}`}>{nm(s.client)}</Link> : null)}
                {row(t("projectType"), s.projectType ? t(`projectType_${s.projectType}` as never) : null)}
                {row(t("supervisor"), s.supervisor?.name)}
                {row(t("staff"), s.staff.map((x) => x.name).join(", "))}
                {row(t("address"), s.address)}
                {row(t("contactName"), [s.contactName, s.contactPhone].filter(Boolean).join(" · "))}
                {s.latitude && s.longitude ? row(t("mapLocation"), <a className="underline underline-offset-4" target="_blank" rel="noopener noreferrer" href={`https://www.openstreetmap.org/?mlat=${s.latitude}&mlon=${s.longitude}#map=17/${s.latitude}/${s.longitude}`}>{s.latitude}, {s.longitude}</a>) : null}
                {row(t("notes"), s.notes)}
              </dl>
            </CardContent>
          </Card>
          {s.commercial ? <Card>
            <CardHeader><CardTitle className="text-base">{t("contract")}</CardTitle></CardHeader>
            <CardContent className="grid gap-3">
              <p className="text-xs text-muted-foreground">{t("contractNote")}</p>
              <dl className="grid gap-4 text-sm sm:grid-cols-2">
                {row(t("contractType"), s.contractType ? t(`contractType_${s.contractType}` as never) : null)}
                {row(t("contractAmount"), s.contractAmount ? <Amount value={s.contractAmount} /> : null)}
                {row(t("contractDate"), d(s.contractDate))}
                {row(t("retentionPct"), s.retentionPct ? `${s.retentionPct}%` : null)}
                {row(t("startDate"), d(s.startDate))}
                {row(t("expectedEndDate"), d(s.expectedEndDate))}
                {s.actualEndDate ? row(t("actualEndDate"), d(s.actualEndDate)) : null}
              </dl>
            </CardContent>
          </Card> : (
            <Card>
              <CardHeader><CardTitle className="text-base">{t("dates")}</CardTitle></CardHeader>
              <CardContent>
                <dl className="grid gap-4 text-sm sm:grid-cols-2">
                  {row(t("startDate"), d(s.startDate))}
                  {row(t("expectedEndDate"), d(s.expectedEndDate))}
                  {s.actualEndDate ? row(t("actualEndDate"), d(s.actualEndDate)) : null}
                </dl>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="work" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle className="text-base">{t("milestones")}</CardTitle>
              {progress ? <MilestoneDialog siteId={s.id} today={today} trigger={<Button size="sm" variant="outline"><Plus className="size-4" aria-hidden />{t("addMilestone")}</Button>} /> : null}
            </CardHeader>
            <CardContent>
              {s.milestones.length === 0 ? <p className="text-sm text-muted-foreground">{t("noMilestones")}</p> : (
                <ul className="grid gap-2 text-sm">
                  {s.milestones.map((m) => (
                    <li key={m.id} className="flex items-start justify-between gap-2 rounded-md border p-2">
                      <div className="min-w-0">
                        <div className="font-medium break-words">{locale === "gu" && m.titleGu ? m.titleGu : m.title}</div>
                        <div className="text-xs text-muted-foreground">
                          {m.plannedDate ? `${t("plannedDate")}: ${d(m.plannedDate)}` : ""}{m.doneDate ? ` · ${t("doneDate")}: ${d(m.doneDate)}` : ""}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <StatusBadge tone={m.status === "DONE" ? "success" : m.status === "IN_PROGRESS" ? "warning" : "neutral"}>{t(`milestone_${m.status}` as never)}</StatusBadge>
                        {progress ? <MilestoneDialog siteId={s.id} milestone={m} today={today} trigger={<Button size="icon" variant="ghost" className="size-8" aria-label={t("editMilestone")}><Pencil className="size-4" aria-hidden /></Button>} /> : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-base">{t("progressHistory")}</CardTitle></CardHeader>
            <CardContent>
              {s.progress.length === 0 ? <p className="text-sm text-muted-foreground">{t("noProgress")}</p> : (
                <ul className="grid gap-2 text-sm">
                  {s.progress.map((p) => (
                    <li key={p.id} className="flex items-start justify-between gap-2 border-b pb-2 last:border-0">
                      <div className="min-w-0"><div>{d(p.asOf)} · {p.by}</div>{p.note ? <div className="text-xs text-muted-foreground break-words">{p.note}</div> : null}</div>
                      <span className="shrink-0 font-medium tabular-nums">{p.progressPct}%</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
          {s.commercial ? <Card className="lg:col-span-2">
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle className="text-base">{t("changeOrders")}</CardTitle>
              {manage ? <ChangeOrderDialog siteId={s.id} /> : null}
            </CardHeader>
            <CardContent className="grid gap-2">
              <p className="text-xs text-muted-foreground">{t("changeOrderNote")}</p>
              {s.changeOrders.length === 0 ? <p className="text-sm text-muted-foreground">{t("noChangeOrders")}</p> : (
                <ul className="grid gap-2 text-sm">
                  {s.changeOrders.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-start justify-between gap-2 rounded-md border p-2">
                      <div className="min-w-0"><div className="font-medium">{c.number}</div><div className="break-words text-muted-foreground">{c.description}</div></div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Amount value={c.amount} />
                        <StatusBadge tone={c.status === "APPROVED_BY_CLIENT" ? "success" : c.status === "REJECTED" ? "danger" : "neutral"}>{t(`co_${c.status}` as never)}</StatusBadge>
                        {manage && c.status === "PROPOSED" ? <DecideChangeOrder id={c.id} today={today} /> : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card> : null}
        </TabsContent>

        <TabsContent value="files">
          <Card><CardContent className="pt-6">
            <SiteFiles siteId={s.id} files={s.files} canPhoto={progress} canDocument={manage && progress} canArchive={manage} />
          </CardContent></Card>
        </TabsContent>

        <TabsContent value="history">
          <Card><CardContent className="pt-6">
            <ul className="grid gap-3 text-sm">
              {s.history.map((h) => (
                <li key={h.id} className="grid gap-0.5 border-b pb-2 last:border-0">
                  <span>{h.from ? t("historyMove", { from: t(`status_${h.from}` as never), to: t(`status_${h.to}` as never) }) : t("historyCreated")}</span>
                  <span className="text-xs text-muted-foreground">{formatDateTime(h.at)} · {h.by}{h.reason ? ` · ${h.reason}` : ""}</span>
                </li>
              ))}
            </ul>
          </CardContent></Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default async function SitePage({ params }: PageProps<"/[locale]/sites/[id]">) {
  const { locale, id } = (await params) as { locale: Locale; id: string };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} id={id} />
    </Suspense>
  );
}

import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Activity, Database, HardDrive, Workflow } from "lucide-react";
import type { Locale } from "@/i18n/routing";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { getSystemStatus } from "@/features/system/queries";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/empty-state";
import { StatusBadge } from "@/components/app/status-badge";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/dates";

export async function generateMetadata({ params }: PageProps<"/[locale]/settings/system">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "system" });
  return { title: t("title") };
}

const RUN_TONE = { SUCCESS: "success", FAILED: "danger", RUNNING: "warning" } as const;

async function Content({ locale }: { locale: Locale }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "system.view");
  const { health, migration, runs } = await getSystemStatus(ctx);
  const t = await getTranslations("system");
  const components = [
    { key: "database", icon: Database, h: health.database },
    { key: "storage", icon: HardDrive, h: health.storage },
    { key: "jobs", icon: Workflow, h: health.jobs },
  ] as const;
  return (
    <div className="grid gap-6">
      <PageHeader title={t("title")} />
      <div className="grid gap-3 sm:grid-cols-3">
        {components.map(({ key, icon: Icon, h }) => (
          <Card key={key}>
            <CardHeader>
              <CardDescription className="flex items-center gap-2">
                <Icon className="size-4" aria-hidden />
                {t(key)}
              </CardDescription>
              <CardTitle className="flex items-center justify-between gap-2 text-base">
                <StatusBadge tone={h.ok ? "success" : "danger"}>{h.ok ? t("ok") : t("down")}</StatusBadge>
                <span className="text-xs font-normal text-muted-foreground tabular">{t("latency", { ms: h.latencyMs })}</span>
              </CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader>
          <CardDescription>{t("migrations")}</CardDescription>
          <CardTitle className="font-mono text-sm break-all">{migration ?? "—"}</CardTitle>
        </CardHeader>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("recentRuns")}</CardTitle>
        </CardHeader>
        <CardContent>
          {runs.length === 0 ? (
            <EmptyState icon={Activity} title={t("noRuns")} />
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead>{t("kind")}</TableHead>
                    <TableHead>{t("status")}</TableHead>
                    <TableHead>{t("started")}</TableHead>
                    <TableHead>{t("finished")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {runs.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>{t.has(`runKinds.${r.kind}` as never) ? t(`runKinds.${r.kind}` as never) : r.kind}</TableCell>
                      <TableCell>
                        <StatusBadge tone={RUN_TONE[r.status as keyof typeof RUN_TONE] ?? "neutral"}>
                          {t.has(`runStatus.${r.status}` as never) ? t(`runStatus.${r.status}` as never) : r.status}
                        </StatusBadge>
                      </TableCell>
                      <TableCell className="text-sm tabular">{formatDateTime(r.startedAt)}</TableCell>
                      <TableCell className="text-sm tabular">{r.finishedAt ? formatDateTime(r.finishedAt) : "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default async function SystemPage({ params }: PageProps<"/[locale]/settings/system">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} />
    </Suspense>
  );
}

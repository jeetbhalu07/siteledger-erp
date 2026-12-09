import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Download, FileSpreadsheet, PenLine } from "lucide-react";
import type { Locale } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { importsData } from "@/features/accounting/queries";
import { BATCH_TONE } from "@/features/accounting/labels";
import { MAX_IMPORT_BYTES, MAX_IMPORT_ROWS } from "@/modules/imports/limits";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/empty-state";
import { StatusBadge } from "@/components/app/status-badge";
import { AdvancedOnly } from "@/components/app/advanced-only";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/dates";
import { AddSourceDialog, UploadForm } from "./import-forms";

export async function generateMetadata({ params }: PageProps<"/[locale]/imports">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "imports" });
  return { title: t("title") };
}

/**
 * Old records (staging): register where records are kept, upload CSV/XLSX or type rows, check them, review, approve.
 * Nothing here reaches the books except an approved opening-balance batch, and only after gate G6 (migration plan).
 */
async function Content({ locale }: { locale: Locale }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "import.run");
  const t = await getTranslations("imports");
  if (ctx.uiMode !== "advanced") return <AdvancedOnly title={t("title")} />;
  const [data, tb] = await Promise.all([importsData(ctx), getTranslations("business")]);
  return (
    <div className="grid grid-cols-1 gap-5">
      <PageHeader title={t("title")} description={t("intro")} actions={<AddSourceDialog />} />
      <div className="rounded-lg border p-3 text-sm">
        <p className="font-medium">{t("planTitle")}</p>
        <p className="text-muted-foreground">
          {data.migration ? t("planChosen", { strategy: t(`strategy_${data.migration.strategy}` as never), date: data.migration.cutoverDate }) : t("planNotChosen")}
        </p>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base"><FileSpreadsheet className="size-4" aria-hidden />{t("uploadTitle")}</CardTitle>
            <CardDescription>{t("uploadIntro", { mb: (MAX_IMPORT_BYTES / 1024 / 1024).toString(), rows: MAX_IMPORT_ROWS })}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            {data.sources.length ? <UploadForm sources={data.sources.map((s) => ({ id: s.id, label: `${s.name} · ${tb(`source_${s.kind}` as never)}` }))} /> : <p className="text-sm text-muted-foreground">{t("needsSource")}</p>}
            <div className="flex flex-wrap gap-2 text-sm">
              {(["OPENING_BALANCES", "HISTORICAL_TRANSACTIONS"] as const).map((k) => (
                <Button key={k} asChild variant="link" size="sm" className="h-auto px-0">
                  <a href={`/api/export/import-template?${new URLSearchParams({ kind: k, locale })}`} download><Download className="size-3.5" aria-hidden />{t("template", { kind: t(`kind_${k}`) })}</a>
                </Button>
              ))}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base"><PenLine className="size-4" aria-hidden />{t("manualTitle")}</CardTitle>
            <CardDescription>{t("manualIntro")}</CardDescription>
          </CardHeader>
          <CardContent>
            {data.sources.length ? <Button asChild variant="outline"><Link href="/imports/manual">{t("manualStart")}</Link></Button> : <p className="text-sm text-muted-foreground">{t("needsSource")}</p>}
          </CardContent>
        </Card>
      </div>
      <section aria-labelledby="sources" className="grid gap-2">
        <h2 id="sources" className="font-medium">{t("sources")}</h2>
        {data.sources.length ? (
          <ul className="flex flex-wrap gap-2">{data.sources.map((s) => <li key={s.id} className="rounded-full border px-3 py-1 text-sm">{s.name} · {tb(`source_${s.kind}` as never)} · {t("batchCount", { count: s.batches })}</li>)}</ul>
        ) : <p className="text-sm text-muted-foreground">{t("noSources")}</p>}
      </section>
      <section aria-labelledby="batches" className="grid gap-2">
        <h2 id="batches" className="font-medium">{t("batches")}</h2>
        {data.batches.length ? (
          <div className="overflow-x-auto rounded-lg border" role="region" aria-label={t("batches")} tabIndex={0}>
            <Table className="min-w-[44rem]">
              <TableHeader><TableRow><TableHead>{t("colName")}</TableHead><TableHead>{t("colKind")}</TableHead><TableHead>{t("colSource")}</TableHead><TableHead>{t("colStatus")}</TableHead><TableHead className="text-right">{t("colRows")}</TableHead><TableHead className="text-right">{t("colProblems")}</TableHead><TableHead>{t("colAdded")}</TableHead></TableRow></TableHeader>
              <TableBody>
                {data.batches.map((b) => (
                  <TableRow key={b.id}>
                    <TableCell className="max-w-56 truncate"><Link href={`/imports/${b.id}`} className="font-medium text-primary underline-offset-4 hover:underline">{b.fileName}</Link></TableCell>
                    <TableCell>{t(`kind_${b.kind}`)}</TableCell>
                    <TableCell className="max-w-40 truncate">{b.source}</TableCell>
                    <TableCell><StatusBadge tone={BATCH_TONE[b.status]}>{t(`status_${b.status}`)}</StatusBadge></TableCell>
                    <TableCell className="text-right tabular-nums">{b.rows}</TableCell>
                    <TableCell className="text-right tabular-nums">{b.errors + b.duplicates}</TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{b.createdBy} · {formatDateTime(b.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : <EmptyState icon={FileSpreadsheet} title={t("noBatches")} />}
      </section>
    </div>
  );
}

export default async function ImportsPage({ params }: PageProps<"/[locale]/imports">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} />
    </Suspense>
  );
}

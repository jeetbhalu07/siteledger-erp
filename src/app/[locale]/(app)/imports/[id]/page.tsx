import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Download } from "lucide-react";
import type { Locale } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { can } from "@/server/authz/authorize";
import { importBatchData } from "@/features/accounting/queries";
import { BATCH_TONE } from "@/features/accounting/labels";
import { PageHeader } from "@/components/app/page-header";
import { StatusBadge } from "@/components/app/status-badge";
import { Amount } from "@/components/app/amount";
import { Pager } from "@/components/app/pager";
import { AdvancedOnly } from "@/components/app/advanced-only";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatBusinessDate, formatDateTime } from "@/lib/dates";
import { BatchActions, MappingEditor } from "./batch-client";

export async function generateMetadata({ params }: PageProps<"/[locale]/imports/[id]">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "imports" });
  return { title: t("batchTitle") };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const ROW_TONE = { VALID: "success", ERROR: "danger", DUPLICATE: "warning" } as const;

async function Content({ locale, id, searchParams }: { locale: Locale; id: string; searchParams: PageProps<"/[locale]/imports/[id]">["searchParams"] }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "import.run");
  const t = await getTranslations("imports");
  if (ctx.uiMode !== "advanced") return <AdvancedOnly title={t("batchTitle")} />;
  if (!UUID.test(id)) notFound();
  const sp = await searchParams;
  const status = typeof sp.status === "string" ? sp.status : "";
  const page = Math.max(1, Number.parseInt(typeof sp.page === "string" ? sp.page : "1", 10) || 1);
  const d = await importBatchData(ctx, id, { page, status });
  if (!d) notFound();
  const [te, tb] = await Promise.all([getTranslations("errors"), getTranslations("business")]);
  const b = d.batch;
  const s = b.summary;
  const live = ["STAGED", "VALIDATED", "APPROVED"].includes(b.status);
  const problem = (k: string) => (te.has(k as never) ? te(k as never) : k);
  const hrefFor = (p: number) => `/imports/${id}?${new URLSearchParams({ ...(status ? { status } : {}), page: String(p) })}`;
  const provenance: [string, string | null][] = [
    [t("source"), b.source ? `${b.source.name} · ${tb(`source_${b.source.kind}` as never)}` : null], [t("fileName"), b.fileName],
    [t("howTyped"), t(`extraction_${b.extraction}` as never)], [t("fingerprint"), `${b.sha256.slice(0, 16)}…`],
    [t("asOfDate"), b.asOfDate ? formatBusinessDate(b.asOfDate) : null], [t("addedBy"), `${b.createdBy} · ${formatDateTime(b.createdAt)}`],
    [t("checkedBy"), b.reviewedBy && b.reviewedAt ? `${b.reviewedBy} · ${formatDateTime(b.reviewedAt)}` : null],
    [t("approvedBy"), b.approvedBy && b.approvedAt ? `${b.approvedBy} · ${formatDateTime(b.approvedAt)}` : null],
    [t("recordedBy"), b.committedBy], [t("archiveReason"), b.archiveReason],
  ];
  return (
    <div className="grid grid-cols-1 gap-5">
      <PageHeader
        title={b.fileName}
        description={`${t(`kind_${b.kind}`)} · ${t(`status_${b.status}`)}`}
        actions={<Button asChild variant="outline"><a href={`/api/export/import-errors?${new URLSearchParams({ id, locale })}`} download><Download className="size-4" aria-hidden />{t("downloadProblems")}</a></Button>}
      />
      <div><StatusBadge tone={BATCH_TONE[b.status]}>{t(`status_${b.status}`)}</StatusBadge></div>
      {s ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {([["rows", s.rows], ["valid", s.valid], ["errors", s.errors], ["duplicates", s.duplicates], ["possibleDuplicates", s.possibleDuplicates]] as const).map(([k, v]) => (
            <Card key={k} className="gap-1 py-3"><CardHeader className="px-3"><CardDescription>{t(`sum_${k}`)}</CardDescription></CardHeader><CardContent className="px-3 text-xl font-semibold tabular-nums">{v}</CardContent></Card>
          ))}
          <Card className="gap-1 py-3">
            <CardHeader className="px-3"><CardDescription>{t("sum_balance")}</CardDescription></CardHeader>
            <CardContent className="grid gap-0.5 px-3 text-sm">
              <span>{t("sum_totals")}: <Amount value={s.totalDebit} /> / <Amount value={s.totalCredit} /></span>
              {s.balanced ? <StatusBadge tone="success">{t("balanced")}</StatusBadge> : <StatusBadge tone={b.kind === "OPENING_BALANCES" ? "danger" : "neutral"}>{t("difference")}: <Amount value={s.difference} /></StatusBadge>}
            </CardContent>
          </Card>
        </div>
      ) : null}

      <BatchActions
        batch={{ id: b.id, kind: b.kind, status: b.status, extraction: b.extraction, reviewed: !!b.reviewedAt, reviewedByMe: b.reviewedById === ctx.auth.userId, possibleDuplicates: s?.possibleDuplicates ?? 0, ready: !!s && s.errors === 0 && s.duplicates === 0 && s.valid > 0 }}
        perms={{ run: can(ctx.auth, "import.run"), approve: can(ctx.auth, "import.approve"), post: can(ctx.auth, "voucher.post") }}
        gate={{ activated: d.activated, migration: d.migration, asOf: b.asOfDate }}
      />

      <Card>
        <CardHeader><CardTitle className="text-base">{t("provenance")}</CardTitle></CardHeader>
        <CardContent>
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {provenance.filter(([, v]) => v).map(([k, v]) => <div key={k} className="grid gap-0.5"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="text-sm break-words">{v}</dd></div>)}
          </dl>
        </CardContent>
      </Card>

      {live && can(ctx.auth, "import.run") ? <MappingEditor id={b.id} header={b.header} fields={d.fieldSpec} mapping={b.fields} /> : null}

      <section aria-labelledby="rows" className="grid gap-3">
        <h2 id="rows" className="font-medium">{t("rows")}</h2>
        <nav className="flex flex-wrap gap-2" aria-label={t("rowFilter")}>
          {["", "VALID", "ERROR", "DUPLICATE"].map((st) => (
            <Button key={st || "all"} asChild size="sm" variant={st === status ? "secondary" : "ghost"}>
              <Link href={`/imports/${id}${st ? `?status=${st}` : ""}`} aria-current={st === status ? "page" : undefined}>{st ? t(`row_${st}` as never) : t("rowAll")}</Link>
            </Button>
          ))}
        </nav>
        <div className="overflow-x-auto rounded-lg border" role="region" aria-label={t("rows")} tabIndex={0}>
          <Table className="min-w-[48rem]">
            <TableHeader>
              <TableRow>
                <TableHead>{t("colRow")}</TableHead><TableHead>{t("colStatus")}</TableHead><TableHead>{t("colSourceRef")}</TableHead>
                {b.header.map((h, i) => <TableHead key={i}>{h}</TableHead>)}
                <TableHead>{t("colProblems")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {d.rows.map((r) => (
                <TableRow key={r.rowNo}>
                  <TableCell className="tabular-nums">{r.rowNo}</TableCell>
                  <TableCell><StatusBadge tone={ROW_TONE[r.status as keyof typeof ROW_TONE] ?? "neutral"}>{t(`row_${r.status}` as never)}</StatusBadge></TableCell>
                  <TableCell className="max-w-40 truncate text-xs text-muted-foreground">{r.sourceRef}</TableCell>
                  {b.header.map((_, i) => <TableCell key={i} className="max-w-40 truncate">{r.raw[i] ?? ""}</TableCell>)}
                  <TableCell className="min-w-56 text-xs">
                    {[...r.errors.map((e) => <span key={e} className="block text-destructive">{problem(e)}</span>), ...r.warnings.map((w) => <span key={w} className="block text-warning-foreground dark:text-warning">{problem(w)}</span>)]}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <Pager page={page} pages={d.pages} total={d.total} hrefFor={hrefFor} />
      </section>
    </div>
  );
}

export default async function BatchPage({ params, searchParams }: PageProps<"/[locale]/imports/[id]">) {
  const { locale, id } = (await params) as { locale: Locale; id: string };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} id={id} searchParams={searchParams} />
    </Suspense>
  );
}

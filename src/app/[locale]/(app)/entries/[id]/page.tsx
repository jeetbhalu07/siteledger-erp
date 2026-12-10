import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { can } from "@/server/authz/authorize";
import { getEntry, today } from "@/features/accounting/queries";
import { ENTRY_TONE } from "@/features/accounting/labels";
import { PageHeader } from "@/components/app/page-header";
import { StatusBadge } from "@/components/app/status-badge";
import { Amount } from "@/components/app/amount";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatBusinessDate, formatDateTime } from "@/lib/dates";
import { EntryActions } from "./entry-actions";
import { EntryDocuments } from "./entry-documents";

export async function generateMetadata({ params }: PageProps<"/[locale]/entries/[id]">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "entries" });
  return { title: t("detailTitle") };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

async function Content({ locale, id }: { locale: Locale; id: string }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "voucher.read");
  if (!UUID.test(id)) notFound();
  const v = await getEntry(ctx, id);
  if (!v) notFound();
  const [t, ta] = await Promise.all([getTranslations("entries"), getTranslations("acct")]);
  const advanced = ctx.uiMode === "advanced";
  const name = (a: { name: string; nameGu: string | null }) => (locale === "gu" && a.nameGu ? a.nameGu : a.name);
  const debitLine = v.lines.find((l) => l.debit !== "0.00");
  const creditLine = v.lines.find((l) => l.credit !== "0.00");
  // Plain-words description of where the money went (simple view); the advanced view adds the full lines.
  const plain: [string, string][] = [];
  if (v.intent === "MONEY_IN" && debitLine && creditLine) plain.push([t("receivedIn"), name(debitLine)], [t("receivedFor"), name(creditLine)]);
  else if (v.intent === "MONEY_OUT" && debitLine && creditLine) plain.push([t("paidFrom"), name(creditLine)], [t("paidFor"), name(debitLine)]);
  else if (v.intent === "TRANSFER" && debitLine && creditLine) plain.push([t("transferFrom"), name(creditLine)], [t("transferTo"), name(debitLine)]);
  const site = v.lines.find((l) => l.site)?.site;
  const details: [string, string | null][] = [
    [t("date"), formatBusinessDate(v.date)], [t("number"), v.number], ...plain,
    [v.intent === "MONEY_OUT" ? t("toWhom") : t("fromWhom"), v.counterparty], [t("site"), site ?? null], [t("reference"), v.referenceNo], [t("note"), v.narration],
    [t("preparedBy"), v.people.createdBy], [t("approvedBy"), v.people.approvedBy], [t("recordedBy"), v.people.postedBy],
    [v.status === "REVERSED" ? t("reversedBy") : t("cancelledBy"), v.status === "REVERSED" || v.status === "CANCELLED" ? v.people.closedBy : null],
    [t("closeReason"), v.closeReason], [t("reversalNumber"), v.reversal ? `${v.reversal.number} · ${formatBusinessDate(v.reversal.date)}` : null],
  ];
  const perms = {
    create: can(ctx.auth, "voucher.create"), approve: can(ctx.auth, "voucher.approve"), post: can(ctx.auth, "voucher.post"), reverse: can(ctx.auth, "voucher.reverse"),
  };

  return (
    <div className="mx-auto grid w-full max-w-3xl grid-cols-1 gap-5">
      <PageHeader title={`${t(`intent_${v.intent}` as never)}${v.number ? ` · ${v.number}` : ""}`} />
      <Card>
        <CardContent className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Amount value={v.amount} className="text-3xl font-semibold" />
            <StatusBadge tone={ENTRY_TONE[v.status]}>{t(`status_${v.status}`)}</StatusBadge>
          </div>
          {v.returnReason ? (
            <p role="status" className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm">{t("returnedWithReason", { reason: v.returnReason })}</p>
          ) : null}
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {details.filter(([, value]) => value).map(([label, value]) => (
              <div key={label} className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-sm break-words">{value}</dd>
              </div>
            ))}
          </dl>
          <EntryActions
            entry={{ id: v.id, status: v.status, createdById: v.createdById, submittedById: v.submittedById, editable: v.editableIntent, needsApproval: v.needsApproval, canFinish: v.activated && v.intentEnabled }}
            perms={perms} userId={ctx.auth.userId} today={today()}
          />
          {v.needsApproval && ["DRAFT", "PENDING_APPROVAL"].includes(v.status) ? (
            <div className="grid gap-1 text-sm text-muted-foreground">
              <p>{v.byPolicy ? t("approvalAll") : t("approvalBecause", { rules: v.approvalRules.join(", ") })}</p>
              {v.requireDocument && !v.documents.length ? <p className="font-medium text-foreground">{t("approvalNeedsDocument")}</p> : null}
            </div>
          ) : null}
          {v.status === "DRAFT" && !(v.activated && v.intentEnabled) ? <p className="text-sm text-muted-foreground">{v.activated ? t(`blocked_${v.intentReason ?? "voucher_gate_closed"}` as never) : t("draftOnlyNotActive")}</p> : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">{t("documents")}</CardTitle></CardHeader>
        <CardContent>
          <EntryDocuments entryId={v.id} documents={v.documents}
            canAdd={perms.create && !["CANCELLED", "REVERSED"].includes(v.status)} canRemove={perms.create && v.status === "DRAFT"} />
        </CardContent>
      </Card>

      {advanced ? (
        <Card>
          <CardHeader><CardTitle className="text-base">{ta("lines")}</CardTitle></CardHeader>
          <CardContent className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow><TableHead>{ta("code")}</TableHead><TableHead>{ta("account")}</TableHead><TableHead className="text-right">{ta("debit")}</TableHead><TableHead className="text-right">{ta("credit")}</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {v.lines.map((l, i) => (
                  <TableRow key={i}>
                    <TableCell className="tabular-nums">{l.code}</TableCell>
                    <TableCell>{name(l)}{l.site ? <span className="text-muted-foreground"> · {l.site}</span> : null}</TableCell>
                    <TableCell className="text-right">{l.debit !== "0.00" ? <Amount value={l.debit} /> : null}</TableCell>
                    <TableCell className="text-right">{l.credit !== "0.00" ? <Amount value={l.credit} /> : null}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow><TableCell colSpan={2}>{ta("total")}</TableCell><TableCell className="text-right"><Amount value={v.amount} /></TableCell><TableCell className="text-right"><Amount value={v.amount} /></TableCell></TableRow>
              </TableFooter>
            </Table>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader><CardTitle className="text-base">{t("history")}</CardTitle></CardHeader>
        <CardContent>
          <ol className="grid gap-3">
            {v.history.map((h, i) => (
              <li key={i} className="grid gap-0.5 border-l-2 pl-3">
                <span className="text-sm font-medium">{t(`event_${h.action.replace("voucher.", "")}` as never)}{h.fileName ? ` · ${h.fileName}` : ""}</span>
                <span className="text-xs text-muted-foreground">{[h.by, formatDateTime(h.at)].filter(Boolean).join(" · ")}</span>
                {h.reason ? <span className="text-sm">{h.reason}</span> : null}
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>
    </div>
  );
}

export default async function EntryPage({ params }: PageProps<"/[locale]/entries/[id]">) {
  const { locale, id } = (await params) as { locale: Locale; id: string };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} id={id} />
    </Suspense>
  );
}

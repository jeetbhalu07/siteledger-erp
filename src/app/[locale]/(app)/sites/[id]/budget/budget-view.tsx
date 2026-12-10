"use client";

import { useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useFieldArray, useForm } from "react-hook-form";
import { useRouter } from "@/i18n/navigation";
import type { SiteBudgetData } from "@/features/budgets/queries";
import { decideBudgetAction, saveBudgetDraftAction, setBudgetThresholdsAction, submitBudgetAction, withdrawBudgetAction } from "@/features/budgets/actions";
import { formatBusinessDate } from "@/lib/dates";
import { useRunAction } from "@/components/app/use-run-action";
import { useMessage } from "@/components/app/use-message";
import { TextField, applyFieldErrors } from "@/components/app/form-bits";
import { Amount } from "@/components/app/amount";
import { StatusBadge } from "@/components/app/status-badge";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { ReasonDialog } from "@/components/app/reason-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

type Level = "NONE" | "OK" | "WARN" | "OVER";
const LEVEL_TONE: Record<Level, "success" | "warning" | "danger" | "neutral"> = { NONE: "neutral", OK: "success", WARN: "warning", OVER: "danger" };
const STATUS_TONE: Record<string, "success" | "warning" | "danger" | "neutral"> = { APPROVED: "success", PENDING_APPROVAL: "warning", DRAFT: "neutral", REJECTED: "danger" };
const cleanAmount = (v: unknown) => String(v ?? "").replace(/[,\s₹]/gu, "");

/**
 * Site budget (P2-M4): the approved budget by cost head with spending so far (posted entries, from the metric
 * registry), warning levels only if the owner set them, and the revision history with its approval workflow.
 * Projected profit and cost to complete are Phase 7.
 */
export function BudgetView({ data }: { data: SiteBudgetData }) {
  const t = useTranslations("budgets");
  const locale = useLocale();
  const nm = (x: { name: string; nameGu: string }) => (locale === "gu" && x.nameGu ? x.nameGu : x.name);
  const open = data.revisions.find((r) => r.status === "DRAFT" || r.status === "PENDING_APPROVAL") ?? null;
  const [editing, setEditing] = useState(false);
  const draft = open?.status === "DRAFT" ? open : null;

  return (
    <div className="grid gap-5">
      <Levels data={data} />

      <Card>
        <CardHeader><CardTitle className="text-base">{t("current")}</CardTitle></CardHeader>
        <CardContent className="grid gap-4">
          {data.current ? (
            <>
              <dl className="grid gap-3 text-sm sm:grid-cols-3">
                <div className="grid gap-0.5"><dt className="text-xs text-muted-foreground">{t("budgetTotal")}</dt><dd><Amount value={data.current.total} className="text-lg font-semibold" /></dd></div>
                <div className="grid gap-0.5"><dt className="text-xs text-muted-foreground">{t("spent")}</dt><dd><Amount value={data.current.spent} className="text-lg font-semibold" /></dd></div>
                <div className="grid gap-0.5"><dt className="text-xs text-muted-foreground">{t("revision")}</dt><dd>{data.current.revisionNo === 1 ? t("original") : t("revisionLabel", { n: data.current.revisionNo - 1 })} · {formatBusinessDate(data.current.effectiveFrom)}</dd></div>
              </dl>
              <ul className="grid gap-2">
                {data.current.rows.map((r) => (
                  <li key={r.costHeadId} className="grid gap-1 rounded-lg border p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{r.code} · {nm(r)}</span>
                      {r.level !== "NONE" ? <StatusBadge tone={LEVEL_TONE[r.level]}>{t(`level_${r.level}`)}</StatusBadge> : null}
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
                      <span>{t("budgetLine")}: <Amount value={r.budget} className="text-foreground" /></span>
                      <span>{t("spent")}: <Amount value={r.spent} className="text-foreground" /></span>
                      {r.pct !== null ? <span>{t("pctSpent", { pct: r.pct })}</span> : null}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          ) : <p className="text-sm text-muted-foreground">{t("noCurrent")}</p>}
          {data.unbudgeted.length ? (
            <div className="grid gap-2">
              <h3 className="text-sm font-medium">{t("unbudgeted")}</h3>
              <ul className="grid gap-1 text-sm">
                {data.unbudgeted.map((u) => (
                  <li key={u.costHeadId ?? "none"} className="flex justify-between gap-2"><span>{u.costHeadId ? `${u.code} · ${nm(u)}` : t("noCostHead")}</span><Amount value={u.spent} /></li>
                ))}
              </ul>
            </div>
          ) : null}
          <p className="text-xs text-muted-foreground">{t("spentNote")}</p>
        </CardContent>
      </Card>

      {data.canManage && (editing || draft) ? (
        <BudgetEditor data={data} draft={draft} onDone={() => setEditing(false)} />
      ) : data.canManage && !open ? (
        <div><Button onClick={() => setEditing(true)}>{data.revisions.length ? t("newRevision") : t("newOriginal")}</Button></div>
      ) : null}

      <Card>
        <CardHeader><CardTitle className="text-base">{t("history")}</CardTitle></CardHeader>
        <CardContent>
          {data.revisions.length ? (
            <ul className="grid gap-3">
              {data.revisions.map((r) => <RevisionRow key={r.id} r={r} data={data} nm={nm} />)}
            </ul>
          ) : <p className="text-sm text-muted-foreground">{t("noRevisions")}</p>}
        </CardContent>
      </Card>
    </div>
  );
}

function Levels({ data }: { data: SiteBudgetData }) {
  const t = useTranslations("budgets");
  const tc = useTranslations("common");
  const msg = useMessage();
  const router = useRouter();
  const uid = useId();
  const [open, setOpen] = useState(false);
  const { run, pending } = useRunAction();
  const initial = data.levels ?? data.suggestedLevels;
  const [warn, setWarn] = useState(String(initial.warnPct));
  const [over, setOver] = useState(String(initial.overPct));
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    const r = await run(() => setBudgetThresholdsAction({ warnPct: Number.parseInt(warn, 10), overPct: Number.parseInt(over, 10) }));
    if (!r.ok) {
      setErr(r.error.fieldErrors ? Object.values(r.error.fieldErrors)[0]?.[0] ?? r.error.messageKey : r.error.messageKey);
      return;
    }
    setOpen(false);
    router.refresh();
  };
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2 text-sm">
      <span className="flex-1">
        {data.levels ? t("levelsSet", { warn: data.levels.warnPct, over: data.levels.overPct })
          : t("levelsNotSet", { warn: data.suggestedLevels.warnPct, over: data.suggestedLevels.overPct })}
      </span>
      {data.canSetLevels ? (
        <Dialog open={open} onOpenChange={(o) => { setOpen(o); setErr(null); }}>
          <DialogTrigger asChild><Button size="sm" variant="outline">{data.levels ? t("changeLevels") : t("setLevels")}</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("levelsTitle")}</DialogTitle>
              <DialogDescription>{t("levelsText")}</DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField id={`${uid}-warn`} label={t("warnPct")}><Input id={`${uid}-warn`} inputMode="numeric" value={warn} onChange={(e) => setWarn(e.target.value)} /></TextField>
              <TextField id={`${uid}-over`} label={t("overPct")}><Input id={`${uid}-over`} inputMode="numeric" value={over} onChange={(e) => setOver(e.target.value)} /></TextField>
            </div>
            {err ? <p role="alert" className="text-sm text-destructive">{msg(err)}</p> : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>{tc("cancel")}</Button>
              <Button type="button" disabled={pending} onClick={() => void save()}>{pending ? tc("saving") : tc("save")}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}

type Draft = SiteBudgetData["revisions"][number];
type EditorValues = { effectiveFrom: string; reason: string; lines: { costHeadId: string; amount: string }[] };

function BudgetEditor({ data, draft, onDone }: { data: SiteBudgetData; draft: Draft | null; onDone: () => void }) {
  const t = useTranslations("budgets");
  const tc = useTranslations("common");
  const locale = useLocale();
  const msg = useMessage();
  const router = useRouter();
  const uid = useId();
  const { run, pending } = useRunAction();
  const isOriginal = draft ? draft.revisionNo === 1 : data.revisions.length === 0;
  const heads = data.costHeads.filter((h) => h.isActive || draft?.lines.some((l) => l.costHeadId === h.id));
  const source = draft?.lines ?? data.current?.rows.map((r) => ({ costHeadId: r.costHeadId, amount: r.budget })) ?? [];
  const form = useForm<EditorValues>({
    defaultValues: {
      effectiveFrom: draft?.effectiveFrom ?? data.today, reason: draft?.reason ?? "",
      lines: heads.map((h) => ({ costHeadId: h.id, amount: source.find((l) => l.costHeadId === h.id)?.amount ?? "" })),
    },
  });
  const { fields } = useFieldArray({ control: form.control, name: "lines" });
  const e = form.formState.errors as Record<string, { message?: string } | undefined>;

  const save = (send: boolean) => form.handleSubmit(async (v) => {
    const lines = v.lines.map((l) => ({ costHeadId: l.costHeadId, amount: cleanAmount(l.amount) })).filter((l) => l.amount !== "");
    const r = await run(() => saveBudgetDraftAction({ siteId: data.site.id, revisionId: draft?.id, version: draft?.version, effectiveFrom: v.effectiveFrom, reason: v.reason, lines }));
    if (!r.ok) {
      applyFieldErrors(r, form.setError as never);
      if (r.error.fieldErrors && Object.keys(r.error.fieldErrors).some((k) => k.startsWith("lines"))) form.setError("root", { message: "budget_amounts_check" });
      return;
    }
    if (send) {
      const s = await run(() => submitBudgetAction({ id: r.data.id }));
      if (!s.ok) return;
    }
    onDone();
    router.refresh();
  });

  if (!heads.length) return <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">{t("needCostHeads")}</p>;

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">{isOriginal ? t("editorOriginal") : t("editorRevision")}</CardTitle></CardHeader>
      <CardContent>
        <form noValidate className="grid gap-4" onSubmit={(ev) => void save(false)(ev)}>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField id={`${uid}-from`} label={t("effectiveFrom")} error={e.effectiveFrom?.message}>
              <Input id={`${uid}-from`} type="date" aria-invalid={!!e.effectiveFrom} {...form.register("effectiveFrom")} />
            </TextField>
            <TextField id={`${uid}-reason`} label={t("reason")} optional={isOriginal} error={e.reason?.message}>
              <Textarea id={`${uid}-reason`} rows={1} aria-invalid={!!e.reason} {...form.register("reason")} />
            </TextField>
          </div>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">{t("byCostHead")}</legend>
            {fields.map((f, i) => {
              const h = heads[i]!;
              return (
                <div key={f.id} className="grid grid-cols-[1fr_10rem] items-center gap-3">
                  <label htmlFor={`${uid}-l${i}`} className="text-sm">{h.code} · {locale === "gu" && h.nameGu ? h.nameGu : h.name}</label>
                  <Input id={`${uid}-l${i}`} inputMode="decimal" className="tabular-nums" placeholder="0.00" {...form.register(`lines.${i}.amount` as const)} />
                </div>
              );
            })}
          </fieldset>
          {e.lines?.message || form.formState.errors.root?.message ? <p role="alert" className="text-sm text-destructive">{msg(e.lines?.message ?? form.formState.errors.root?.message)}</p> : null}
          {e._?.message ? <p role="alert" className="text-sm text-destructive">{msg(e._.message)}</p> : null}
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            {!draft ? <Button type="button" variant="ghost" onClick={onDone}>{tc("cancel")}</Button> : null}
            <Button type="submit" variant="outline" disabled={pending}>{t("saveDraft")}</Button>
            <Button type="button" disabled={pending} onClick={(ev) => void save(true)(ev)}>{t("sendForApproval")}</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function RevisionRow({ r, data, nm }: { r: Draft; data: SiteBudgetData; nm: (x: { name: string; nameGu: string }) => string }) {
  const t = useTranslations("budgets");
  const router = useRouter();
  const { run, pending } = useRunAction();
  const mine = r.createdById === data.userId;
  const head = (id: string) => data.costHeads.find((h) => h.id === id);
  const refresh = (ok: boolean) => { if (ok) router.refresh(); };
  return (
    <li className="grid gap-2 rounded-lg border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{r.revisionNo === 1 ? t("original") : t("revisionLabel", { n: r.revisionNo - 1 })}</span>
        <StatusBadge tone={STATUS_TONE[r.status] ?? "neutral"}>{t(`status_${r.status}`)}</StatusBadge>
        <span className="text-muted-foreground">{t("from", { date: formatBusinessDate(r.effectiveFrom) })}</span>
        <Amount value={r.total} className="ml-auto font-medium" />
      </div>
      {r.reason ? <p className="text-muted-foreground">{r.reason}</p> : null}
      <p className="text-xs text-muted-foreground">
        {t("preparedBy", { name: r.createdBy })}{r.decidedBy ? ` · ${t(r.status === "APPROVED" ? "approvedBy" : "rejectedBy", { name: r.decidedBy })}` : ""}{r.decisionNote ? ` · ${r.decisionNote}` : ""}
      </p>
      <details>
        <summary className="cursor-pointer text-xs text-muted-foreground">{t("showLines")}</summary>
        <ul className="mt-2 grid gap-1">
          {r.lines.map((l) => {
            const h = head(l.costHeadId);
            return <li key={l.costHeadId} className="flex justify-between gap-2"><span>{h ? `${h.code} · ${nm(h)}` : ""}</span><Amount value={l.amount} /></li>;
          })}
        </ul>
      </details>
      {r.status === "PENDING_APPROVAL" ? (
        <div className="flex flex-wrap gap-2">
          {data.canApprove && !mine ? (
            <>
              <ConfirmDialog trigger={<Button size="sm" disabled={pending}>{t("approve")}</Button>} title={t("approveTitle")} description={t("approveText")} confirmLabel={t("approve")}
                onConfirm={async () => refresh((await run(() => decideBudgetAction({ id: r.id, approve: true, note: null }), { success: t("approved") })).ok)} />
              <ReasonDialog trigger={<Button size="sm" variant="outline" disabled={pending}>{t("reject")}</Button>} title={t("rejectTitle")} description={t("rejectText")} confirmLabel={t("reject")} destructive
                onConfirm={async (reason) => {
                  const res = await run(() => decideBudgetAction({ id: r.id, approve: false, note: reason }));
                  refresh(res.ok);
                  return res;
                }} />
            </>
          ) : data.canApprove && mine ? <span className="text-xs text-muted-foreground">{t("notYourOwn")}</span> : null}
          {data.canManage ? (
            <Button size="sm" variant="ghost" disabled={pending} onClick={async () => refresh((await run(() => withdrawBudgetAction({ id: r.id }))).ok)}>{t("withdraw")}</Button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

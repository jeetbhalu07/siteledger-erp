"use client";

import { useId, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CalendarClock, Pause, Pencil, Play, Plus, Square, Zap } from "lucide-react";
import { toast } from "sonner";
import { Link, useRouter } from "@/i18n/navigation";
import { runRecurringNowAction, saveRecurringTemplateAction, setRecurringStatusAction } from "@/features/recurring/actions";
import type { RecurringData } from "@/features/recurring/queries";
import { recurringTemplateSchema } from "@/modules/recurring/schemas";
import { useRunAction } from "@/components/app/use-run-action";
import { useMessage } from "@/components/app/use-message";
import { NativeSelect, TextField, applyFieldErrors } from "@/components/app/form-bits";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { EmptyState } from "@/components/app/empty-state";
import { StatusBadge } from "@/components/app/status-badge";
import { Amount } from "@/components/app/amount";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { formatBusinessDate } from "@/lib/dates";

type Template = RecurringData["templates"][number];
const MODES = ["CASH", "BANK", "UPI", "CHEQUE", "OTHER"] as const;
const TONE = { ACTIVE: "success", PAUSED: "warning", ENDED: "neutral" } as const;

/** Recurring entries (P2-M7): each due date becomes a draft in the preparer's name; nothing is recorded automatically. */
export function RecurringView({ data }: { data: RecurringData }) {
  const t = useTranslations("recurring");
  const tq = useTranslations("quick");
  const locale = useLocale();
  const router = useRouter();
  const msg = useMessage();
  const { run, pending } = useRunAction();
  const nm = (x: { name: string; nameGu: string }) => (locale === "gu" && x.nameGu ? x.nameGu : x.name);
  const weekday = (n: number) => t(`weekday_${n}` as never);
  const scheduleText = (x: Template) => (x.frequency === "MONTHLY" ? t("everyMonth", { day: x.dayOfMonth ?? 1 }) : t("everyWeek", { day: weekday(x.weekday ?? 0) }));
  const status = async (x: Template, s: "ACTIVE" | "PAUSED" | "ENDED", success: string) => {
    const r = await run(() => setRecurringStatusAction({ id: x.id, version: x.version, status: s }), { success });
    if (r.ok) router.refresh();
    return r;
  };

  return (
    <div className="grid gap-4">
      <p className="rounded-lg border bg-muted/40 px-3 py-2 text-sm">{t("draftsOnly")}</p>
      <div><TemplateDialog data={data} trigger={<Button className="h-11"><Plus className="size-4" aria-hidden />{t("add")}</Button>} /></div>
      {data.templates.length ? (
        <ul className="grid gap-3">
          {data.templates.map((x) => (
            <li key={x.id} className="grid gap-3 rounded-xl border p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="grid min-w-0 gap-0.5">
                  <span className="font-medium">{x.name}</span>
                  <span className="text-sm text-muted-foreground">{[x.category ? nm(x.category) : null, x.site, tq(`kind_${x.intent === "MONEY_IN" ? "IN" : "OUT"}`)].filter(Boolean).join(" · ")}</span>
                </div>
                <div className="grid justify-items-end gap-1">
                  {x.payload ? <Amount value={x.payload.amount} className="text-lg font-semibold" /> : null}
                  <StatusBadge tone={TONE[x.status]}>{t(`status_${x.status}`)}</StatusBadge>
                </div>
              </div>
              <div className="grid gap-0.5 text-sm">
                <span>{scheduleText(x)}</span>
                <span className="text-muted-foreground">{x.nextRunDate && x.status === "ACTIVE" ? t("nextDraft", { date: formatBusinessDate(x.nextRunDate) }) : t("noNext")}</span>
                <span className="text-muted-foreground">{t("preparedBy", { name: x.preparedBy })}</span>
              </div>
              {x.occurrences.length ? (
                <ul className="grid gap-1 text-sm" aria-label={t("recent")}>
                  {x.occurrences.map((o) => (
                    <li key={o.date} className="flex flex-wrap gap-2">
                      <span className="tabular-nums">{formatBusinessDate(o.date)}</span>
                      {o.status === "CREATED" && o.voucherId ? <Link className="underline underline-offset-2" href={`/entries/${o.voucherId}`}>{t("draftMade")}</Link>
                        : o.status === "CREATED" ? <span className="text-muted-foreground">{t("draftDeleted")}</span>
                        : <span className="text-destructive">{t("notMade", { reason: msg(o.error ?? undefined) })}</span>}
                    </li>
                  ))}
                </ul>
              ) : null}
              {x.status !== "ENDED" ? (
                <div className="flex flex-wrap gap-2">
                  {x.status === "ACTIVE" ? (
                    <Button variant="outline" className="h-11" disabled={pending}
                      onClick={async () => { const r = await run(() => runRecurringNowAction({ id: x.id })); if (r.ok) { toast.success(t("madeNow", { n: r.data.created })); router.refresh(); } }}>
                      <Zap className="size-4" aria-hidden />{t("makeDueNow")}
                    </Button>
                  ) : null}
                  {x.status === "ACTIVE"
                    ? <Button variant="outline" className="h-11" disabled={pending} onClick={() => void status(x, "PAUSED", t("paused"))}><Pause className="size-4" aria-hidden />{t("pause")}</Button>
                    : <Button variant="outline" className="h-11" disabled={pending} onClick={() => void status(x, "ACTIVE", t("resumed"))}><Play className="size-4" aria-hidden />{t("resume")}</Button>}
                  {x.own ? <TemplateDialog data={data} edit={x} trigger={<Button variant="outline" className="h-11" aria-label={t("editOne", { name: x.name })}><Pencil className="size-4" aria-hidden />{t("edit")}</Button>} /> : null}
                  <ConfirmDialog title={t("endTitle")} description={t("endBody")} confirmLabel={t("end")} destructive
                    trigger={<Button variant="ghost" className="h-11 text-destructive" disabled={pending}><Square className="size-4" aria-hidden />{t("end")}</Button>}
                    onConfirm={async () => { await status(x, "ENDED", t("ended")); }} />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : <EmptyState icon={CalendarClock} title={t("empty")}><p className="text-sm text-muted-foreground">{t("emptyHint")}</p></EmptyState>}
    </div>
  );
}

function TemplateDialog({ data, edit, trigger }: { data: RecurringData; edit?: Template; trigger: ReactNode }) {
  const t = useTranslations("recurring");
  const te = useTranslations("entries");
  const tq = useTranslations("quick");
  const tc = useTranslations("common");
  const msg = useMessage();
  const router = useRouter();
  const uid = useId();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const { run, pending } = useRunAction();
  const nm = (x: { name: string; nameGu: string }) => (locale === "gu" && x.nameGu ? x.nameGu : x.name);
  const p = edit?.payload;
  const defaults = {
    id: edit?.id, version: edit?.version, name: edit?.name ?? "", intent: edit?.intent ?? "MONEY_OUT",
    payload: {
      amount: p?.amount ?? "", categoryId: p?.categoryId ?? "", siteId: p?.siteId ?? "", partyId: p?.partyId ?? "",
      paymentMode: p?.paymentMode ?? (data.money.some((m) => m.kind === "cash") ? "CASH" : "BANK"), moneyAccountId: p?.moneyAccountId ?? "", narration: p?.narration ?? "",
    },
    frequency: edit?.frequency ?? "MONTHLY", dayOfMonth: edit?.dayOfMonth ?? null, weekday: edit?.weekday ?? null,
    startDate: edit?.startDate ?? data.today, endDate: edit?.endDate ?? "",
  };
  const form = useForm({ resolver: zodResolver(recurringTemplateSchema), defaultValues: defaults as never });
  const v = useWatch({ control: form.control }) as typeof defaults;
  const errs = form.formState.errors as Record<string, { message?: string } & Record<string, { message?: string }>>;
  const pe = (errs.payload ?? {}) as Record<string, { message?: string } | undefined>;
  const e = errs as unknown as Record<string, { message?: string } | undefined>;
  const direction = v.intent === "MONEY_IN" ? "IN" : "OUT";
  const mode = v.payload?.paymentMode ?? "CASH";
  const money = mode === "CASH" ? data.money.filter((m) => m.kind === "cash") : mode === "OTHER" ? data.money : data.money.filter((m) => m.kind === "bank");
  const asNumber = (x: unknown) => (x === "" || x == null ? null : Number(x));

  const submit = form.handleSubmit(async (values) => {
    const r = await run(() => saveRecurringTemplateAction(values as never));
    if (!r.ok) {
      applyFieldErrors(r, form.setError);
      const f = r.error.fieldErrors ?? {};
      for (const [k, m] of Object.entries(f)) if (["amount", "categoryId", "siteId", "partyId", "moneyAccountId", "paymentMode"].includes(k)) form.setError(`payload.${k}` as never, { message: m[0] });
      return;
    }
    toast.success(r.data.status === "ENDED" ? t("savedNoDates") : t("saved"));
    setOpen(false);
    router.refresh();
  });

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) form.reset(defaults as never); }}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <form noValidate onSubmit={(ev) => void submit(ev)} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{edit ? t("editTitle") : t("addTitle")}</DialogTitle>
            <DialogDescription>{t("formNote")}</DialogDescription>
          </DialogHeader>
          <TextField id={`${uid}-name`} label={t("name")} hint={t("nameHint")} error={e.name?.message}>
            <Input id={`${uid}-name`} className="h-11" aria-invalid={!!e.name} {...form.register("name")} />
          </TextField>
          <TextField id={`${uid}-kind`} label={tq("kind")}>
            <NativeSelect id={`${uid}-kind`} className="h-11" {...form.register("intent", { onChange: () => form.setValue("payload.categoryId" as never, "" as never) })}>
              <option value="MONEY_OUT">{tq("kind_OUT")}</option>
              <option value="MONEY_IN">{tq("kind_IN")}</option>
            </NativeSelect>
          </TextField>
          <TextField id={`${uid}-amt`} label={te("amount")} error={pe.amount?.message}>
            <Input id={`${uid}-amt`} className="h-11" inputMode="decimal" autoComplete="off" placeholder="0.00" aria-invalid={!!pe.amount} {...form.register("payload.amount")} />
          </TextField>
          <TextField id={`${uid}-cat`} label={direction === "IN" ? tq("receivedFor") : tq("paidFor")} error={pe.categoryId?.message}>
            <NativeSelect id={`${uid}-cat`} className="h-11" aria-invalid={!!pe.categoryId} {...form.register("payload.categoryId")}>
              <option value="">{t("chooseCategory")}</option>
              {data.categories.filter((c) => c.direction === direction).map((c) => <option key={c.id} value={c.id}>{nm(c)}{c.approved ? "" : ` (${tq("notApproved")})`}</option>)}
            </NativeSelect>
          </TextField>
          <TextField id={`${uid}-site`} label={te("site")} optional error={pe.siteId?.message}>
            <NativeSelect id={`${uid}-site`} className="h-11" {...form.register("payload.siteId")}>
              <option value="">{te("noSite")}</option>
              {data.sites.map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}
            </NativeSelect>
          </TextField>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField id={`${uid}-mode`} label={direction === "IN" ? tq("howReceived") : tq("howPaid")}>
              <NativeSelect id={`${uid}-mode`} className="h-11" {...form.register("payload.paymentMode", { onChange: () => form.setValue("payload.moneyAccountId" as never, "" as never) })}>
                {MODES.map((m) => <option key={m} value={m}>{tq(`mode_${m}`)}</option>)}
              </NativeSelect>
            </TextField>
            <TextField id={`${uid}-money`} label={direction === "IN" ? te("receivedIn") : te("paidFrom")} error={pe.moneyAccountId?.message}>
              <NativeSelect id={`${uid}-money`} className="h-11" aria-invalid={!!pe.moneyAccountId} {...form.register("payload.moneyAccountId")}>
                <option value="">{te("chooseAccount")}</option>
                {money.map((m) => <option key={m.id} value={m.id}>{nm(m)}</option>)}
              </NativeSelect>
            </TextField>
          </div>
          <TextField id={`${uid}-party`} label={direction === "IN" ? te("fromWhom") : te("toWhom")} optional error={pe.partyId?.message}>
            <NativeSelect id={`${uid}-party`} className="h-11" {...form.register("payload.partyId")}>
              <option value="">{tq("noParty")}</option>
              {data.parties.map((x) => <option key={x.id} value={x.id}>{nm(x)} · {x.code}</option>)}
            </NativeSelect>
          </TextField>
          <TextField id={`${uid}-note`} label={te("note")} optional>
            <Textarea id={`${uid}-note`} rows={2} {...form.register("payload.narration")} />
          </TextField>
          <fieldset className="grid gap-4 rounded-lg border p-3">
            <legend className="px-1 text-sm font-medium">{t("schedule")}</legend>
            <TextField id={`${uid}-freq`} label={t("frequency")}>
              <NativeSelect id={`${uid}-freq`} className="h-11" {...form.register("frequency")}>
                <option value="MONTHLY">{t("monthly")}</option>
                <option value="WEEKLY">{t("weekly")}</option>
              </NativeSelect>
            </TextField>
            {v.frequency === "WEEKLY" ? (
              <TextField id={`${uid}-wd`} label={t("weekdayLabel")} error={e.weekday?.message}>
                <NativeSelect id={`${uid}-wd`} className="h-11" aria-invalid={!!e.weekday} {...form.register("weekday", { setValueAs: asNumber })}>
                  <option value="">{t("chooseDay")}</option>
                  {[1, 2, 3, 4, 5, 6, 0].map((n) => <option key={n} value={n}>{t(`weekday_${n}` as never)}</option>)}
                </NativeSelect>
              </TextField>
            ) : (
              <TextField id={`${uid}-dom`} label={t("dayOfMonth")} hint={t("dayOfMonthHint")} error={e.dayOfMonth?.message}>
                <NativeSelect id={`${uid}-dom`} className="h-11" aria-invalid={!!e.dayOfMonth} {...form.register("dayOfMonth", { setValueAs: asNumber })}>
                  <option value="">{t("chooseDay")}</option>
                  {Array.from({ length: 31 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
                </NativeSelect>
              </TextField>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField id={`${uid}-start`} label={t("startDate")} error={e.startDate?.message}>
                <Input id={`${uid}-start`} type="date" className="h-11" {...form.register("startDate")} />
              </TextField>
              <TextField id={`${uid}-end`} label={t("endDate")} optional error={e.endDate?.message}>
                <Input id={`${uid}-end`} type="date" className="h-11" {...form.register("endDate")} />
              </TextField>
            </div>
          </fieldset>
          {e._?.message ? <p role="alert" className="text-sm text-destructive">{msg(e._.message)}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>{tc("cancel")}</Button>
            <Button type="submit" disabled={pending}>{pending ? tc("saving") : tc("save")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

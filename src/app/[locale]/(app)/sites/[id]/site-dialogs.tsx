"use client";

import { useId, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { useRouter } from "@/i18n/navigation";
import { addChangeOrderAction, changeSiteStatusAction, decideChangeOrderAction, recordProgressAction, saveMilestoneAction } from "@/features/sites/actions";
import { changeOrderSchema, MILESTONE_STATUSES, milestoneSchema, progressSchema, siteStatusSchema } from "@/modules/sites/schemas";
import { statusNeedsReason, type SiteStatusKey } from "@/modules/sites/lifecycle";
import { useRunAction } from "@/components/app/use-run-action";
import { NativeSelect, TextField, applyFieldErrors } from "@/components/app/form-bits";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

function Shell({ trigger, title, description, open, setOpen, children, onSubmit, pending }: {
  trigger: ReactNode; title: string; description?: string; open: boolean; setOpen: (o: boolean) => void; children: ReactNode; onSubmit: () => void; pending: boolean;
}) {
  const tc = useTranslations("common");
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <form onSubmit={(e) => { e.preventDefault(); onSubmit(); }} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description ? <DialogDescription>{description}</DialogDescription> : null}
          </DialogHeader>
          {children}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>{tc("cancel")}</Button>
            <Button type="submit" disabled={pending}>{pending ? tc("saving") : tc("save")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Moves the site to another status. Pausing and reopening need a reason. */
export function StatusDialog({ siteId, version, from, next, today }: { siteId: string; version: number; from: SiteStatusKey; next: readonly SiteStatusKey[]; today: string }) {
  const t = useTranslations("sites");
  const id = useId();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { run, pending } = useRunAction();
  const form = useForm<z.input<typeof siteStatusSchema>, unknown, z.output<typeof siteStatusSchema>>({
    resolver: zodResolver(siteStatusSchema), defaultValues: { id: siteId, version, to: next[0] as never, reason: "", onDate: today },
  });
  const to = useWatch({ control: form.control, name: "to" }) as SiteStatusKey;
  const e = form.formState.errors;
  const submit = form.handleSubmit(async (v) => {
    const r = await run(() => changeSiteStatusAction({ ...v, version }), { success: t("statusChanged") });
    if (r.ok) { setOpen(false); router.refresh(); } else applyFieldErrors(r, form.setError);
  });
  if (!next.length) return null;
  return (
    <Shell open={open} setOpen={setOpen} pending={pending} onSubmit={submit} title={t("changeStatus")} description={t("statusNote")}
      trigger={<Button variant="outline" className="h-11">{t("changeStatus")}</Button>}>
      <TextField id={`${id}-to`} label={t("newStatus")}>
        <NativeSelect id={`${id}-to`} className="h-11" {...form.register("to")}>
          {next.map((s) => <option key={s} value={s}>{t(`status_${s}`)}</option>)}
        </NativeSelect>
      </TextField>
      {to === "COMPLETED" || (to === "ACTIVE" && from === "UPCOMING") ? (
        <TextField id={`${id}-on`} label={to === "COMPLETED" ? t("actualEndDate") : t("startDate")} error={e.onDate?.message}>
          <Input id={`${id}-on`} type="date" className="h-11" max={today} {...form.register("onDate")} />
        </TextField>
      ) : null}
      <TextField id={`${id}-reason`} label={t("reason")} optional={!statusNeedsReason(from, to)} error={e.reason?.message}>
        <Textarea id={`${id}-reason`} rows={2} aria-invalid={!!e.reason} {...form.register("reason")} />
      </TextField>
    </Shell>
  );
}

export function ProgressDialog({ siteId, today, current }: { siteId: string; today: string; current: string }) {
  const t = useTranslations("sites");
  const id = useId();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { run, pending } = useRunAction();
  const form = useForm<z.input<typeof progressSchema>, unknown, z.output<typeof progressSchema>>({
    resolver: zodResolver(progressSchema), defaultValues: { siteId, asOf: today, progressPct: current, note: "" },
  });
  const e = form.formState.errors;
  const submit = form.handleSubmit(async (v) => {
    const r = await run(() => recordProgressAction(v), { success: t("progressSaved") });
    if (r.ok) { setOpen(false); form.reset({ siteId, asOf: today, progressPct: v.progressPct, note: "" }); router.refresh(); } else applyFieldErrors(r, form.setError);
  });
  return (
    <Shell open={open} setOpen={setOpen} pending={pending} onSubmit={submit} title={t("addProgress")} description={t("progressNote")}
      trigger={<Button className="h-11">{t("addProgress")}</Button>}>
      <TextField id={`${id}-pct`} label={t("progressPct")} error={e.progressPct?.message}>
        <Input id={`${id}-pct`} inputMode="decimal" className="h-11" aria-invalid={!!e.progressPct} {...form.register("progressPct")} />
      </TextField>
      <TextField id={`${id}-asof`} label={t("asOf")} error={e.asOf?.message}>
        <Input id={`${id}-asof`} type="date" className="h-11" max={today} {...form.register("asOf")} />
      </TextField>
      <TextField id={`${id}-note`} label={t("note")} optional><Textarea id={`${id}-note`} rows={2} {...form.register("note")} /></TextField>
    </Shell>
  );
}

type Milestone = { id: string; title: string; titleGu: string | null; plannedDate: string; doneDate: string; status: string; notes: string | null };

export function MilestoneDialog({ siteId, milestone, today, trigger }: { siteId: string; milestone?: Milestone; today: string; trigger: ReactNode }) {
  const t = useTranslations("sites");
  const id = useId();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { run, pending } = useRunAction();
  const defaults = milestone
    ? { id: milestone.id, siteId, title: milestone.title, titleGu: milestone.titleGu ?? "", plannedDate: milestone.plannedDate, doneDate: milestone.doneDate || today, status: milestone.status as never, notes: milestone.notes ?? "" }
    : { siteId, title: "", titleGu: "", plannedDate: "", doneDate: today, status: "PLANNED" as const, notes: "" };
  const form = useForm<z.input<typeof milestoneSchema>, unknown, z.output<typeof milestoneSchema>>({ resolver: zodResolver(milestoneSchema), defaultValues: defaults });
  const e = form.formState.errors;
  const status = useWatch({ control: form.control, name: "status" });
  const submit = form.handleSubmit(async (v) => {
    const r = await run(() => saveMilestoneAction(v), { success: t("milestoneSaved") });
    if (r.ok) { setOpen(false); if (!milestone) form.reset(defaults); router.refresh(); } else applyFieldErrors(r, form.setError);
  });
  return (
    <Shell open={open} setOpen={setOpen} pending={pending} onSubmit={submit} title={milestone ? t("editMilestone") : t("addMilestone")} trigger={trigger}>
      <TextField id={`${id}-title`} label={t("milestoneTitle")} error={e.title?.message}>
        <Input id={`${id}-title`} className="h-11" aria-invalid={!!e.title} {...form.register("title")} />
      </TextField>
      <TextField id={`${id}-titlegu`} label={t("milestoneTitleGu")} optional><Input id={`${id}-titlegu`} lang="gu" className="h-11" {...form.register("titleGu")} /></TextField>
      <TextField id={`${id}-planned`} label={t("plannedDate")} optional><Input id={`${id}-planned`} type="date" className="h-11" {...form.register("plannedDate")} /></TextField>
      <TextField id={`${id}-status`} label={t("status")}>
        <NativeSelect id={`${id}-status`} className="h-11" {...form.register("status")}>
          {MILESTONE_STATUSES.map((s) => <option key={s} value={s}>{t(`milestone_${s}`)}</option>)}
        </NativeSelect>
      </TextField>
      {status === "DONE" ? (
        <TextField id={`${id}-done`} label={t("doneDate")} error={e.doneDate?.message}>
          <Input id={`${id}-done`} type="date" className="h-11" max={today} {...form.register("doneDate")} />
        </TextField>
      ) : null}
      <TextField id={`${id}-notes`} label={t("note")} optional><Textarea id={`${id}-notes`} rows={2} {...form.register("notes")} /></TextField>
    </Shell>
  );
}

export function ChangeOrderDialog({ siteId }: { siteId: string }) {
  const t = useTranslations("sites");
  const id = useId();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { run, pending } = useRunAction();
  const defaults = { siteId, number: "", description: "", amount: "", reduction: false };
  const form = useForm<z.input<typeof changeOrderSchema>, unknown, z.output<typeof changeOrderSchema>>({ resolver: zodResolver(changeOrderSchema), defaultValues: defaults });
  const e = form.formState.errors;
  const reduction = useWatch({ control: form.control, name: "reduction" });
  const submit = form.handleSubmit(async (v) => {
    const r = await run(() => addChangeOrderAction(v), { success: t("changeOrderSaved") });
    if (r.ok) { setOpen(false); form.reset(defaults); router.refresh(); } else applyFieldErrors(r, form.setError);
  });
  return (
    <Shell open={open} setOpen={setOpen} pending={pending} onSubmit={submit} title={t("addChangeOrder")} description={t("changeOrderNote")}
      trigger={<Button variant="outline" className="h-11">{t("addChangeOrder")}</Button>}>
      <TextField id={`${id}-no`} label={t("changeOrderNo")} error={e.number?.message}><Input id={`${id}-no`} className="h-11" {...form.register("number")} /></TextField>
      <TextField id={`${id}-desc`} label={t("changeOrderDesc")} error={e.description?.message}><Textarea id={`${id}-desc`} rows={2} {...form.register("description")} /></TextField>
      <TextField id={`${id}-amt`} label={t("changeOrderAmount")} error={e.amount?.message}><Input id={`${id}-amt`} inputMode="decimal" className="h-11" {...form.register("amount")} /></TextField>
      <div className="flex items-center gap-2">
        <Checkbox id={`${id}-red`} checked={!!reduction} onCheckedChange={(v) => form.setValue("reduction", v === true)} />
        <Label htmlFor={`${id}-red`}>{t("changeOrderReduction")}</Label>
      </div>
    </Shell>
  );
}

export function DecideChangeOrder({ id, today }: { id: string; today: string }) {
  const t = useTranslations("sites");
  const router = useRouter();
  const { run, pending } = useRunAction();
  const go = async (status: "APPROVED_BY_CLIENT" | "REJECTED") => {
    const r = await run(() => decideChangeOrderAction({ id, status, decidedOn: today }), { success: t("changeOrderDecided") });
    if (r.ok) router.refresh();
  };
  return (
    <div className="flex gap-2">
      <Button size="sm" variant="outline" disabled={pending} onClick={() => go("APPROVED_BY_CLIENT")}>{t("co_approve")}</Button>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => go("REJECTED")}>{t("co_reject")}</Button>
    </div>
  );
}

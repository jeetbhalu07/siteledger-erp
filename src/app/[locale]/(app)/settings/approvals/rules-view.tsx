"use client";

import { useId, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Pencil, Plus, ShieldCheck } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { saveApprovalRuleAction, setApprovalRuleActiveAction } from "@/features/approvals/actions";
import type { ApprovalRulesData } from "@/features/approvals/queries";
import { approvalRuleSchema, RULE_INTENTS } from "@/modules/approvals/schemas";
import { useRunAction } from "@/components/app/use-run-action";
import { useMessage } from "@/components/app/use-message";
import { NativeSelect, TextField, applyFieldErrors } from "@/components/app/form-bits";
import { EmptyState } from "@/components/app/empty-state";
import { StatusBadge } from "@/components/app/status-badge";
import { Amount } from "@/components/app/amount";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

type Rule = ApprovalRulesData["rules"][number];

/** Approval rules (P2-M7). The owner sets the values; nothing is suggested or pre-filled. */
export function RulesView({ data }: { data: ApprovalRulesData }) {
  const t = useTranslations("approvalRules");
  const te = useTranslations("entries");
  const locale = useLocale();
  const router = useRouter();
  const { run, pending } = useRunAction();
  const nm = (x: { name: string; nameGu: string }) => (locale === "gu" && x.nameGu ? x.nameGu : x.name);

  return (
    <div className="grid gap-4">
      <p className="rounded-lg border bg-muted/40 px-3 py-2 text-sm">{data.everyEntry ? t("everyEntryOn") : t("everyEntryOff")}</p>
      <div><RuleDialog data={data} trigger={<Button className="h-11"><Plus className="size-4" aria-hidden />{t("add")}</Button>} /></div>
      {data.rules.length ? (
        <ul className="grid gap-3">
          {data.rules.map((r) => (
            <li key={r.id} className="grid gap-2 rounded-xl border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{r.name}</span>
                <StatusBadge tone={r.isActive ? "success" : "neutral"}>{r.isActive ? t("on") : t("off")}</StatusBadge>
              </div>
              <ul className="grid gap-0.5 text-sm text-muted-foreground">
                <li>{r.intent ? t("whenKind", { kind: te(`intent_${r.intent}` as never) }) : t("anyKind")}</li>
                {r.minAmount ? <li className="flex flex-wrap gap-1">{t("fromAmount")} <Amount value={r.minAmount} /></li> : null}
                {r.category ? <li>{t("whenCategory", { name: nm(r.category) })}</li> : null}
                {r.site ? <li>{t("whenSite", { name: r.site })}</li> : null}
                {r.requireDocument ? <li className="text-foreground">{t("needsDocument")}</li> : null}
              </ul>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-sm">
                  <Switch checked={r.isActive} disabled={pending} aria-label={t("toggle", { name: r.name })}
                    onCheckedChange={async (c) => { const x = await run(() => setApprovalRuleActiveAction({ id: r.id, version: r.version, active: c })); if (x.ok) router.refresh(); }} />
                  {r.isActive ? t("on") : t("off")}
                </label>
                <RuleDialog data={data} edit={r} trigger={<Button size="sm" variant="outline" className="h-9" aria-label={t("editOne", { name: r.name })}><Pencil className="size-4" aria-hidden />{t("edit")}</Button>} />
              </div>
            </li>
          ))}
        </ul>
      ) : <EmptyState icon={ShieldCheck} title={t("empty")}><p className="text-sm text-muted-foreground">{t("emptyHint")}</p></EmptyState>}
    </div>
  );
}

function RuleDialog({ data, edit, trigger }: { data: ApprovalRulesData; edit?: Rule; trigger: ReactNode }) {
  const t = useTranslations("approvalRules");
  const te = useTranslations("entries");
  const tc = useTranslations("common");
  const msg = useMessage();
  const router = useRouter();
  const uid = useId();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const { run, pending } = useRunAction();
  const nm = (x: { name: string; nameGu: string }) => (locale === "gu" && x.nameGu ? x.nameGu : x.name);
  const defaults = {
    id: edit?.id, version: edit?.version, name: edit?.name ?? "", intent: edit?.intent ?? "", minAmount: edit?.minAmount ?? "",
    categoryId: edit?.categoryId ?? "", siteId: edit?.siteId ?? "", requireDocument: edit?.requireDocument ?? false,
  };
  const form = useForm({ resolver: zodResolver(approvalRuleSchema), defaultValues: defaults as never });
  const e = form.formState.errors as Record<string, { message?: string } | undefined>;

  const submit = form.handleSubmit(async (values) => {
    const r = await run(() => saveApprovalRuleAction(values as never));
    if (!r.ok) {
      applyFieldErrors(r, form.setError);
      return;
    }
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
          <TextField id={`${uid}-name`} label={t("name")} error={e.name?.message}>
            <Input id={`${uid}-name`} className="h-11" aria-invalid={!!e.name} {...form.register("name")} />
          </TextField>
          <TextField id={`${uid}-kind`} label={t("kind")} optional>
            <NativeSelect id={`${uid}-kind`} className="h-11" {...form.register("intent")}>
              <option value="">{t("anyKind")}</option>
              {RULE_INTENTS.map((k) => <option key={k} value={k}>{te(`intent_${k}` as never)}</option>)}
            </NativeSelect>
          </TextField>
          <TextField id={`${uid}-amt`} label={t("minAmount")} optional hint={t("minAmountHint")} error={e.minAmount?.message}>
            <Input id={`${uid}-amt`} className="h-11" inputMode="decimal" autoComplete="off" placeholder="0.00" aria-invalid={!!e.minAmount} {...form.register("minAmount")} />
          </TextField>
          <TextField id={`${uid}-cat`} label={t("category")} optional error={e.categoryId?.message}>
            <NativeSelect id={`${uid}-cat`} className="h-11" {...form.register("categoryId")}>
              <option value="">{t("anyCategory")}</option>
              {data.categories.map((c) => <option key={c.id} value={c.id}>{nm(c)}</option>)}
            </NativeSelect>
          </TextField>
          <TextField id={`${uid}-site`} label={t("site")} optional error={e.siteId?.message}>
            <NativeSelect id={`${uid}-site`} className="h-11" {...form.register("siteId")}>
              <option value="">{t("anySite")}</option>
              {data.sites.map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}
            </NativeSelect>
          </TextField>
          <Controller control={form.control} name={"requireDocument" as never} render={({ field }) => (
            <label className="flex items-start gap-2 text-sm"><Checkbox checked={!!field.value} onCheckedChange={(c) => field.onChange(c === true)} className="mt-0.5" />
              <span className="grid gap-0.5"><span>{t("requireDocument")}</span><span className="text-xs text-muted-foreground">{t("requireDocumentHint")}</span></span></label>
          )} />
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

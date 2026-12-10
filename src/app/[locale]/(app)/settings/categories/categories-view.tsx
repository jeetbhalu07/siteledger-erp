"use client";

import { useId, useMemo, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowDown, ArrowUp, Pencil, Plus, Tags } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import type { CategoriesData } from "@/features/categories/queries";
import {
  addStarterCategoriesAction, approveCategoryAction, moveCategoryAction, saveCategoryAction, saveCostHeadAction, setCategoryActiveAction, setCostHeadActiveAction,
} from "@/features/categories/actions";
import { categoryAccountProblem, categorySchema, COST_HEAD_KINDS, costHeadSchema, type CategoryDirection } from "@/modules/categories/schemas";
import { useRunAction } from "@/components/app/use-run-action";
import { useMessage } from "@/components/app/use-message";
import { AccountPicker, NativeSelect, TextField, applyFieldErrors } from "@/components/app/form-bits";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { StatusBadge } from "@/components/app/status-badge";
import { EmptyState } from "@/components/app/empty-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

type Category = CategoriesData["categories"][number];
type CostHead = CategoriesData["costHeads"][number];

export function CategoriesView({ data }: { data: CategoriesData }) {
  const t = useTranslations("categories");
  const locale = useLocale();
  const nm = (x: { name: string; nameGu?: string | null }) => (locale === "gu" && x.nameGu ? x.nameGu : x.name);
  const [q, setQ] = useState("");
  const [direction, setDirection] = useState<"" | CategoryDirection>("");
  const [status, setStatus] = useState<"" | "APPROVED" | "DRAFT" | "inactive">("");
  const uid = useId();

  const list = data.categories.filter((c) =>
    (!direction || c.direction === direction)
    && (!status || (status === "inactive" ? !c.isActive : c.isActive && c.status === status))
    && (!q || `${c.name} ${c.nameGu}`.toLowerCase().includes(q.toLowerCase())));
  const missingStarters = data.starters.filter((s) => !s.exists);

  return (
    <Tabs defaultValue="categories" className="grid gap-4">
      <TabsList className="w-full sm:w-auto">
        <TabsTrigger value="categories">{t("tabCategories")}</TabsTrigger>
        <TabsTrigger value="heads">{t("tabCostHeads")}</TabsTrigger>
      </TabsList>

      <TabsContent value="categories" className="grid gap-4">
        <div className="flex flex-wrap gap-2">
          <CategoryDialog data={data} trigger={<Button><Plus className="size-4" aria-hidden />{t("add")}</Button>} />
          {missingStarters.length ? <StarterDialog data={data} /> : null}
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_12rem_12rem]">
          <div className="grid gap-1.5">
            <Label htmlFor={`${uid}-q`}>{t("search")}</Label>
            <Input id={`${uid}-q`} type="search" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${uid}-dir`}>{t("direction")}</Label>
            <NativeSelect id={`${uid}-dir`} value={direction} onChange={(e) => setDirection(e.target.value as never)}>
              <option value="">{t("all")}</option>
              <option value="OUT">{t("direction_OUT")}</option>
              <option value="IN">{t("direction_IN")}</option>
            </NativeSelect>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${uid}-st`}>{t("status")}</Label>
            <NativeSelect id={`${uid}-st`} value={status} onChange={(e) => setStatus(e.target.value as never)}>
              <option value="">{t("all")}</option>
              <option value="APPROVED">{t("status_APPROVED")}</option>
              <option value="DRAFT">{t("status_DRAFT")}</option>
              <option value="inactive">{t("inactive")}</option>
            </NativeSelect>
          </div>
        </div>
        {data.categories.length === 0 ? (
          <EmptyState icon={Tags} title={t("empty")}><p className="text-sm text-muted-foreground">{t("emptyHint")}</p></EmptyState>
        ) : list.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noMatch")}</p>
        ) : (
          (["OUT", "IN"] as const).map((d) => {
            const rows = list.filter((c) => c.direction === d);
            if (!rows.length) return null;
            return (
              <section key={d} className="grid gap-2" aria-labelledby={`${uid}-${d}`}>
                <h2 id={`${uid}-${d}`} className="text-sm font-medium text-muted-foreground">{t(`direction_${d}`)}</h2>
                <ul className="grid gap-2">
                  {rows.map((c) => <CategoryRow key={c.id} c={c} data={data} nm={nm} canMove={!q && !status && !direction} />)}
                </ul>
              </section>
            );
          })
        )}
      </TabsContent>

      <TabsContent value="heads" className="grid gap-4">
        <p className="text-sm text-muted-foreground">{t("costHeadsHint")}</p>
        <div><CostHeadDialog trigger={<Button><Plus className="size-4" aria-hidden />{t("addCostHead")}</Button>} /></div>
        {data.costHeads.length ? (
          <ul className="grid gap-2">
            {data.costHeads.map((h) => <CostHeadRow key={h.id} h={h} nm={nm} />)}
          </ul>
        ) : <EmptyState icon={Tags} title={t("noCostHeads")} />}
      </TabsContent>
    </Tabs>
  );
}

function CategoryRow({ c, data, nm, canMove }: { c: Category; data: CategoriesData; nm: (x: { name: string; nameGu?: string | null }) => string; canMove: boolean }) {
  const t = useTranslations("categories");
  const router = useRouter();
  const { run, pending } = useRunAction();
  const act = async (fn: () => Promise<{ ok: boolean }>, ok?: string) => {
    const r = await run(fn as never, ok ? { success: ok } : {});
    if ((r as { ok: boolean }).ok) router.refresh();
  };
  return (
    <li>
      <Card className="py-3">
        <CardContent className="flex flex-wrap items-center gap-3 px-3">
          {canMove ? (
            <div className="flex flex-col">
              <Button type="button" variant="ghost" size="icon" className="size-7" disabled={pending} aria-label={t("moveUp", { name: nm(c) })}
                onClick={() => void act(() => moveCategoryAction({ id: c.id, to: "up" }))}><ArrowUp className="size-4" aria-hidden /></Button>
              <Button type="button" variant="ghost" size="icon" className="size-7" disabled={pending} aria-label={t("moveDown", { name: nm(c) })}
                onClick={() => void act(() => moveCategoryAction({ id: c.id, to: "down" }))}><ArrowDown className="size-4" aria-hidden /></Button>
            </div>
          ) : null}
          <div className="grid min-w-0 flex-1 gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{nm(c)}</span>
              {c.status === "APPROVED" ? <StatusBadge tone="success">{t("status_APPROVED")}</StatusBadge> : <StatusBadge tone="warning">{t("status_DRAFT")}</StatusBadge>}
              {!c.isActive ? <StatusBadge tone="neutral">{t("inactive")}</StatusBadge> : null}
              {c.requiresSite ? <StatusBadge tone="neutral">{t("siteNeeded")}</StatusBadge> : null}
              {c.restricted ? <StatusBadge tone="neutral">{t("officeOnly")}</StatusBadge> : null}
            </div>
            <p className="truncate text-sm text-muted-foreground">
              {t("goesTo", { account: nm(c.account) })}{c.costHead ? ` · ${t("costHeadLabel", { head: nm(c.costHead) })}` : ""}
              {c.recorded ? ` · ${t("usedCount", { n: c.recorded })}` : ""}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {c.status === "DRAFT" && data.canApprove ? (
              <ConfirmDialog trigger={<Button size="sm" disabled={pending}>{t("approve")}</Button>} title={t("approveTitle", { name: nm(c) })}
                description={t("approveText", { account: nm(c.account) })} confirmLabel={t("approve")}
                onConfirm={() => act(() => approveCategoryAction({ id: c.id }), t("approved"))} />
            ) : null}
            <CategoryDialog data={data} edit={c} trigger={<Button size="sm" variant="outline" aria-label={t("editOne", { name: nm(c) })}><Pencil className="size-4" aria-hidden />{t("edit")}</Button>} />
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => void act(() => setCategoryActiveAction({ id: c.id, active: !c.isActive }))}>
              {c.isActive ? t("turnOff") : t("turnOn")}
            </Button>
          </div>
        </CardContent>
      </Card>
    </li>
  );
}

function CategoryDialog({ data, edit, trigger }: { data: CategoriesData; edit?: Category; trigger: ReactNode }) {
  const t = useTranslations("categories");
  const tc = useTranslations("common");
  const ta = useTranslations("accounts");
  const msg = useMessage();
  const router = useRouter();
  const uid = useId();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const { run, pending } = useRunAction();
  const defaults = {
    id: edit?.id, version: edit?.version, name: edit?.name ?? "", nameGu: edit?.nameGu ?? "", direction: (edit?.direction ?? "OUT") as CategoryDirection,
    accountId: edit?.accountId ?? "", costHeadId: edit?.costHeadId ?? "", requiresSite: edit?.requiresSite ?? false, restricted: edit?.restricted ?? false,
  };
  const form = useForm({ resolver: zodResolver(categorySchema), defaultValues: defaults as never });
  const v = useWatch({ control: form.control }) as typeof defaults;
  const e = form.formState.errors as Record<string, { message?: string } | undefined>;
  const accounts = useMemo(() => data.accounts.filter((a) => !categoryAccountProblem(v.direction ?? "OUT", { ...a, isGroup: false, status: "ACTIVE", bookKind: "BUSINESS" }, false)), [data.accounts, v.direction]);
  const chosen = data.accounts.find((a) => a.id === v.accountId);
  const locked = !!edit && edit.recorded > 0;
  const nm = (x: { name: string; nameGu?: string | null }) => (locale === "gu" && x.nameGu ? x.nameGu : x.name);

  const submit = form.handleSubmit(async (values) => {
    const r = await run(() => saveCategoryAction(values as never));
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
            <DialogDescription>{edit?.status === "APPROVED" ? t("reapproveNote") : t("draftNote")}</DialogDescription>
          </DialogHeader>
          <TextField id={`${uid}-name`} label={t("name")} error={e.name?.message}>
            <Input id={`${uid}-name`} aria-invalid={!!e.name} {...form.register("name")} />
          </TextField>
          <TextField id={`${uid}-gu`} label={t("nameGu")} optional error={e.nameGu?.message}>
            <Input id={`${uid}-gu`} lang="gu" {...form.register("nameGu")} />
          </TextField>
          <TextField id={`${uid}-dir`} label={t("direction")}>
            <NativeSelect id={`${uid}-dir`} disabled={locked} {...form.register("direction", { onChange: () => form.setValue("accountId", "") })}>
              <option value="OUT">{t("direction_OUT")}</option>
              <option value="IN">{t("direction_IN")}</option>
            </NativeSelect>
          </TextField>
          <TextField id={`${uid}-acc`} label={t("account")} error={e.accountId?.message} hint={locked ? t("lockedHint") : t("accountHint")}>
            <Controller control={form.control} name={"accountId" as never} render={({ field }) => (
              locked ? <Input id={`${uid}-acc`} readOnly value={chosen ? nm(chosen) : ""} /> : (
                <AccountPicker id={`${uid}-acc`} value={String(field.value ?? "")} onChange={field.onChange} accounts={accounts} invalid={!!e.accountId}
                  placeholder={t("chooseAccount")} groupLabel={(cls) => ta(`class_${cls}` as never)} />
              )
            )} />
          </TextField>
          {chosen?.accountClass === "EXPENSE" ? (
            <TextField id={`${uid}-head`} label={t("costHead")} optional error={e.costHeadId?.message}>
              <NativeSelect id={`${uid}-head`} disabled={locked} {...form.register("costHeadId")}>
                <option value="">{t("noCostHead")}</option>
                {data.costHeads.filter((h) => h.isActive || h.id === v.costHeadId).map((h) => <option key={h.id} value={h.id}>{h.code} · {nm(h)}</option>)}
              </NativeSelect>
            </TextField>
          ) : null}
          <div className="grid gap-3">
            <Controller control={form.control} name={"requiresSite" as never} render={({ field }) => (
              <label className="flex items-start gap-2 text-sm"><Checkbox checked={!!field.value} onCheckedChange={(c) => field.onChange(c === true)} className="mt-0.5" />
                <span className="grid gap-0.5"><span>{t("requiresSite")}</span><span className="text-xs text-muted-foreground">{t("requiresSiteHint")}</span></span></label>
            )} />
            <Controller control={form.control} name={"restricted" as never} render={({ field }) => (
              <label className="flex items-start gap-2 text-sm"><Checkbox checked={!!field.value} onCheckedChange={(c) => field.onChange(c === true)} className="mt-0.5" />
                <span className="grid gap-0.5"><span>{t("restricted")}</span><span className="text-xs text-muted-foreground">{t("restrictedHint")}</span></span></label>
            )} />
          </div>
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

function StarterDialog({ data }: { data: CategoriesData }) {
  const t = useTranslations("categories");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const available = data.starters.filter((s) => !s.exists);
  const [keys, setKeys] = useState<string[]>(available.map((s) => s.key));
  const { run, pending } = useRunAction();
  const add = async () => {
    const r = await run(() => addStarterCategoriesAction({ keys }));
    if (!r.ok) return;
    setOpen(false);
    router.refresh();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) setKeys(available.map((s) => s.key)); }}>
      <DialogTrigger asChild><Button variant="outline">{t("starters")}</Button></DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("startersTitle")}</DialogTitle>
          <DialogDescription>{t("startersText")}</DialogDescription>
        </DialogHeader>
        <fieldset className="grid gap-2">
          <legend className="sr-only">{t("startersTitle")}</legend>
          {available.map((s) => (
            <label key={s.key} className="flex items-center gap-2 text-sm">
              <Checkbox checked={keys.includes(s.key)} onCheckedChange={(c) => setKeys((k) => (c === true ? [...k, s.key] : k.filter((x) => x !== s.key)))} />
              <span>{locale === "gu" ? s.nameGu : s.name}</span>
              <span className="text-xs text-muted-foreground">· {t(`direction_${s.direction}`)}</span>
            </label>
          ))}
        </fieldset>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>{tc("cancel")}</Button>
          <Button type="button" disabled={pending || !keys.length} onClick={() => void add()}>{pending ? tc("saving") : t("startersAdd", { n: keys.length })}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CostHeadRow({ h, nm }: { h: CostHead; nm: (x: { name: string; nameGu?: string | null }) => string }) {
  const t = useTranslations("categories");
  const router = useRouter();
  const { run, pending } = useRunAction();
  return (
    <li>
      <Card className="py-3">
        <CardContent className="flex flex-wrap items-center gap-3 px-3">
          <div className="grid min-w-0 flex-1 gap-0.5">
            <span className="font-medium">{h.code} · {nm(h)}</span>
            <span className="text-sm text-muted-foreground">{t(`kind_${h.kind}`)}{!h.isActive ? ` · ${t("inactive")}` : ""}</span>
          </div>
          <CostHeadDialog edit={h} trigger={<Button size="sm" variant="outline" aria-label={t("editOne", { name: nm(h) })}><Pencil className="size-4" aria-hidden />{t("edit")}</Button>} />
          <Button size="sm" variant="ghost" disabled={pending} onClick={async () => {
            const r = await run(() => setCostHeadActiveAction({ id: h.id, active: !h.isActive }));
            if (r.ok) router.refresh();
          }}>{h.isActive ? t("turnOff") : t("turnOn")}</Button>
        </CardContent>
      </Card>
    </li>
  );
}

function CostHeadDialog({ edit, trigger }: { edit?: CostHead; trigger: ReactNode }) {
  const t = useTranslations("categories");
  const tc = useTranslations("common");
  const router = useRouter();
  const uid = useId();
  const [open, setOpen] = useState(false);
  const { run, pending } = useRunAction();
  const defaults = { id: edit?.id, version: edit?.version, code: edit?.code ?? "", name: edit?.name ?? "", nameGu: edit?.nameGu ?? "", kind: edit?.kind ?? "OTHER_DIRECT" };
  const form = useForm({ resolver: zodResolver(costHeadSchema), defaultValues: defaults as never });
  const e = form.formState.errors as Record<string, { message?: string } | undefined>;
  const submit = form.handleSubmit(async (values) => {
    const r = await run(() => saveCostHeadAction(values as never));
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
      <DialogContent>
        <form noValidate onSubmit={(ev) => void submit(ev)} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{edit ? t("editCostHead") : t("addCostHead")}</DialogTitle>
            <DialogDescription>{t("costHeadsHint")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
            <TextField id={`${uid}-code`} label={t("code")} error={e.code?.message}>
              <Input id={`${uid}-code`} className="uppercase" aria-invalid={!!e.code} {...form.register("code")} />
            </TextField>
            <TextField id={`${uid}-name`} label={t("name")} error={e.name?.message}>
              <Input id={`${uid}-name`} aria-invalid={!!e.name} {...form.register("name")} />
            </TextField>
          </div>
          <TextField id={`${uid}-gu`} label={t("nameGu")} optional>
            <Input id={`${uid}-gu`} lang="gu" {...form.register("nameGu")} />
          </TextField>
          <TextField id={`${uid}-kind`} label={t("kind")}>
            <NativeSelect id={`${uid}-kind`} {...form.register("kind")}>
              {COST_HEAD_KINDS.map((k) => <option key={k} value={k}>{t(`kind_${k}`)}</option>)}
            </NativeSelect>
          </TextField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>{tc("cancel")}</Button>
            <Button type="submit" disabled={pending}>{pending ? tc("saving") : tc("save")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

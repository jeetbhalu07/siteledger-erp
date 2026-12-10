"use client";

import { useState, type ReactNode } from "react";
import { useForm, useWatch, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useLocale, useTranslations } from "next-intl";
import { Check, CircleDashed, CircleHelp, Landmark, Plus, Users, Wallet, FileStack, Lock } from "lucide-react";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StatusBadge } from "@/components/app/status-badge";
import { EmptyState } from "@/components/app/empty-state";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { useMessage } from "@/components/app/use-message";
import { useRunAction } from "@/components/app/use-run-action";
import { Link, useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { formatBusinessDate } from "@/lib/dates";
import { formatINR } from "@/lib/money";
import { SETUP_STEPS, type SetupStep } from "@/modules/setup/steps";
import type { BusinessSetupData } from "@/features/business/queries";
import {
  activateAccountingAction, confirmStakeholderAction, createFiscalYearAction, createMoneyAccountAction, provisionChartAction,
  recordChartApprovalAction, registerSourceAction, saveBusinessProfileAction, saveStakeholderAction, setFyStartMonthAction,
  setGstStatusAction, setLegalStructureAction, setStakeholderActiveAction,
} from "@/features/business/actions";
import { chartApprovalSchema, moneyAccountSchema, ownerSchema, profileSchema, sourceSchema } from "@/features/business/schemas";

type Data = BusinessSetupData;
type StepState = Data["status"]["steps"][SetupStep];

const REQUIRED_COUNT = 7;

/** Shared helpers ---------------------------------------------------------------------------- */

/** Shows server-side field errors on the form (the server always re-validates). */
function applyFieldErrors(r: { ok: boolean; error?: { fieldErrors?: Record<string, string[]> } }, setError: (name: never, e: { message?: string }) => void) {
  if (!r.ok && r.error?.fieldErrors) for (const [k, v] of Object.entries(r.error.fieldErrors)) setError(k as never, { message: v[0] });
}

function StateBadge({ s }: { s: StepState }) {
  const t = useTranslations("business");
  if (s.state === "done") return <StatusBadge tone="success">{t("state_done")}</StatusBadge>;
  if (s.state === "undecided") return <StatusBadge tone="warning">{t("state_undecided")}</StatusBadge>;
  if (s.state === "optional") return <StatusBadge tone="neutral">{t("state_optional")}</StatusBadge>;
  return <StatusBadge tone={s.blocksActivation ? "danger" : "neutral"}>{t("state_todo")}</StatusBadge>;
}

function StepMeta({ s }: { s: StepState }) {
  const t = useTranslations("business");
  const msg = useMessage();
  if (s.state === "done") return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      {s.waitingOn.map((w) => <StatusBadge key={w} tone="neutral">{t(`waiting_${w}`)}</StatusBadge>)}
      {s.blocksActivation ? <span>{t("blocks")}</span> : null}
      {s.issues.map((i) => <span key={i} className="basis-full">{msg(i)}</span>)}
    </div>
  );
}

function TextField({ id, label, error, optional, children }: { id: string; label: string; error?: string; optional?: boolean; children: ReactNode }) {
  const t = useTranslations("common");
  const msg = useMessage();
  return (
    <Field data-invalid={!!error}>
      <FieldLabel htmlFor={id}>
        {label}
        {optional ? <span className="font-normal text-muted-foreground"> ({t("optional")})</span> : null}
      </FieldLabel>
      {children}
      {error ? <FieldError>{msg(error)}</FieldError> : null}
    </Field>
  );
}

/** Radio-like option cards (keyboard and screen-reader friendly). */
function Choice<T extends string>({ name, value, options, onChange, disabled, label }: {
  name: string; value: T | null; options: { value: T; label: string; hint?: string }[]; onChange: (v: T) => void; disabled?: boolean; label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid gap-2 sm:grid-cols-2">
      {options.map((o) => {
        const checked = value === o.value;
        return (
          <label key={o.value} className={cn(
            "flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
            checked ? "border-primary bg-primary/5" : "hover:bg-muted/50", disabled && "cursor-not-allowed opacity-60",
          )}>
            <input type="radio" className="sr-only" name={name} value={o.value} checked={checked} disabled={disabled} onChange={() => onChange(o.value)} />
            <span className={cn("mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border", checked && "border-primary bg-primary text-primary-foreground")} aria-hidden>
              {checked ? <Check className="size-3" /> : null}
            </span>
            <span className="grid gap-0.5">
              <span className="font-medium">{o.label}</span>
              {o.hint ? <span className="text-xs text-muted-foreground">{o.hint}</span> : null}
            </span>
          </label>
        );
      })}
    </div>
  );
}

function NextLink({ step }: { step: SetupStep }) {
  const t = useTranslations("business");
  const i = SETUP_STEPS.indexOf(step);
  const next = SETUP_STEPS[i + 1];
  if (!next) return null;
  return (
    <Button asChild variant="outline">
      <Link href={`/settings/business?step=${next}`}>{t("next")}</Link>
    </Button>
  );
}

/** Wizard frame ---------------------------------------------------------------------------- */

export function SetupWizard({ data, step, permissions }: { data: Data; step: SetupStep; permissions: string[] }) {
  const t = useTranslations("business");
  const can = (p: string) => permissions.includes(p);
  const doneCount = SETUP_STEPS.filter((s) => s !== "history" && s !== "review" && data.status.steps[s].state === "done").length;
  const current = data.status.steps[step];
  const body: Record<SetupStep, ReactNode> = {
    profile: <ProfileStep data={data} />,
    structure: <StructureStep data={data} />,
    owners: <PeopleStep data={data} />,
    gst: <GstStep data={data} canEdit={can("accounting.policy.manage")} />,
    year: <YearStep data={data} canEdit={can("period.manage")} />,
    money: <MoneyStep data={data} canEdit={can("cashbank.manage")} />,
    accounts: <AccountsStep data={data} canCreate={can("coa.manage")} canApprove={can("accounting.policy.manage")} />,
    history: <HistoryStep data={data} canEdit={can("import.run")} />,
    review: <ReviewStep data={data} canActivate={can("accounting.policy.manage")} />,
  };
  return (
    <div className="grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
      <nav aria-label={t("steps")} className="min-w-0">
        <p className="mb-2 text-sm text-muted-foreground" data-testid="setup-progress">{t("progress", { done: doneCount, total: REQUIRED_COUNT })}</p>
        <ol className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2 lg:mx-0 lg:grid lg:gap-1 lg:overflow-visible lg:px-0">
          {SETUP_STEPS.map((s, i) => {
            const st = data.status.steps[s];
            const active = s === step;
            return (
              <li key={s} className="shrink-0">
                <Link
                  href={`/settings/business?step=${s}`}
                  aria-current={active ? "step" : undefined}
                  className={cn(
                    "flex items-center gap-2 rounded-md border px-3 py-2 text-sm lg:border-transparent",
                    active ? "border-primary bg-primary/5 font-medium lg:border-primary" : "hover:bg-muted",
                  )}
                >
                  <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-full border text-[11px]",
                    st.state === "done" ? "border-success bg-success text-white" : st.state === "undecided" ? "border-warning text-warning-foreground dark:text-warning" : "")} aria-hidden>
                    {st.state === "done" ? <Check className="size-3" /> : st.state === "undecided" ? <CircleHelp className="size-3" /> : i + 1}
                  </span>
                  <span className="whitespace-nowrap">{t(`step_${s}`)}</span>
                </Link>
              </li>
            );
          })}
        </ol>
      </nav>
      <Card className="min-w-0">
        <CardHeader className="gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-lg">{t(`step_${step}`)}</CardTitle>
            <StateBadge s={current} />
          </div>
          <CardDescription>{t(`help_${step}`)}</CardDescription>
          <StepMeta s={current} />
        </CardHeader>
        <CardContent className="grid gap-6">{body[step]}</CardContent>
      </Card>
    </div>
  );
}

/** 1. Business details ------------------------------------------------------------------------ */

function ProfileStep({ data }: { data: Data }) {
  const t = useTranslations("business");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending } = useRunAction();
  const form = useForm<z.input<typeof profileSchema>, unknown, z.output<typeof profileSchema>>({ resolver: zodResolver(profileSchema), defaultValues: data.profile });
  const e = form.formState.errors;
  const onSubmit = form.handleSubmit(async (values) => {
    const r = await run(() => saveBusinessProfileAction(values), { success: tc("saved") });
    if (r.ok) router.push("/settings/business?step=structure");
    else applyFieldErrors(r, form.setError);
  });
  const f = (k: keyof typeof data.profile, label: string, opts: { optional?: boolean; type?: string; auto?: string; upper?: boolean } = {}) => (
    <TextField id={`bp-${k}`} label={label} error={e[k]?.message} optional={opts.optional}>
      <Input id={`bp-${k}`} type={opts.type ?? "text"} autoComplete={opts.auto} className={opts.upper ? "uppercase" : undefined} aria-invalid={!!e[k]} {...form.register(k)} />
    </TextField>
  );
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5">
      <FieldGroup className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">{f("legalName", t("legalName"), { auto: "organization" })}</div>
        {f("tradeName", t("tradeName"), { optional: true })}
        {f("pan", t("pan"), { optional: true, upper: true })}
        {f("registrationNo", t("registrationNo"), { optional: true })}
        {f("phone", t("phone"), { optional: true, type: "tel", auto: "tel-national" })}
        {f("email", t("email"), { optional: true, type: "email", auto: "email" })}
        <div className="sm:col-span-2">{f("addressLine1", t("address"), { optional: true, auto: "address-line1" })}</div>
        <div className="sm:col-span-2">{f("addressLine2", t("addressLine2"), { optional: true, auto: "address-line2" })}</div>
        {f("city", t("city"), { optional: true })}
        {f("district", t("district"), { optional: true })}
        {f("state", t("state"), { optional: true })}
        {f("pincode", t("pincode"), { optional: true, auto: "postal-code" })}
      </FieldGroup>
      <div><Button type="submit" disabled={pending}>{pending ? tc("saving") : t("saveContinue")}</Button></div>
    </form>
  );
}

/** 2. Business type ----------------------------------------------------------------------------- */

const STRUCTURES = ["UNDECIDED", "PROPRIETORSHIP", "PARTNERSHIP", "LLP", "PRIVATE_LIMITED"] as const;

function StructureStep({ data }: { data: Data }) {
  const t = useTranslations("business");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending } = useRunAction();
  const [value, setValue] = useState<(typeof STRUCTURES)[number] | null>(data.legalStructure);
  const save = async () => {
    if (!value) return;
    const r = await run(() => setLegalStructureAction({ legalStructure: value }), { success: tc("saved") });
    if (r.ok) router.push("/settings/business?step=owners");
  };
  return (
    <div className="grid gap-4">
      {data.structureLocked ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Lock className="size-4" aria-hidden />{t("structure_lockedNote")}</p> : null}
      <Choice name="structure" label={t("step_structure")} value={value} onChange={setValue} disabled={data.structureLocked}
        options={STRUCTURES.map((s) => ({ value: s, label: t(`structure_${s}`) }))} />
      {value === "UNDECIDED" ? <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">{t("structure_undecidedNote")}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button onClick={save} disabled={pending || !value || data.structureLocked || value === data.legalStructure}>{pending ? tc("saving") : t("saveContinue")}</Button>
        <NextLink step="structure" />
      </div>
    </div>
  );
}

/** 3. Owners and people ------------------------------------------------------------------------- */

type Person = Data["owners"][number];
const AUTHORITY = ["NONE", "JOINT", "SOLE"] as const;

function PeopleStep({ data }: { data: Data }) {
  const t = useTranslations("business");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending } = useRunAction();
  const [editing, setEditing] = useState<Person | "new" | null>(null);
  return (
    <div className="grid gap-4">
      {!data.structureDecided ? <p className="text-sm text-muted-foreground">{t("peopleConfirmHint")}</p> : null}
      {data.owners.length === 0 ? (
        <EmptyState icon={Users} title={t("peopleEmpty")} />
      ) : (
        <ul className="grid gap-2" aria-label={t("step_owners")}>
          {data.owners.map((o) => (
            <li key={o.id} className={cn("flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between", !o.isActive && "opacity-60")}>
              <div className="min-w-0 space-y-1">
                <p className="truncate font-medium">{o.name}{o.nameGu ? <span className="font-normal text-muted-foreground" lang="gu"> · {o.nameGu}</span> : null}</p>
                <div className="flex flex-wrap gap-1.5">
                  <StatusBadge tone="neutral">{t(`role_${o.role}`)}</StatusBadge>
                  <StatusBadge tone={o.recordStatus === "CONFIRMED" ? "success" : "warning"}>{t(`record_${o.recordStatus}`)}</StatusBadge>
                  {!o.isActive ? <StatusBadge tone="neutral">{tc("inactive")}</StatusBadge> : null}
                </div>
                <p className="text-xs text-muted-foreground">
                  {[o.ownershipPct && `${t("ownershipPct")}: ${o.ownershipPct}`, o.profitSharePct && `${t("profitSharePct")}: ${o.profitSharePct}`,
                    o.lossSharePct && `${t("lossSharePct")}: ${o.lossSharePct}`, o.agreedCapital && `${t("agreedCapital")}: ${formatINR(o.agreedCapital)}`].filter(Boolean).join(" · ")}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => setEditing(o)}>{tc("edit")}</Button>
                {o.recordStatus === "DRAFT" && o.isActive && data.structureDecided && o.role !== "TO_BE_CONFIRMED" ? (
                  <Button size="sm" disabled={pending} onClick={async () => { const r = await run(() => confirmStakeholderAction({ id: o.id }), { success: t("peopleConfirmed") }); if (r.ok) router.refresh(); }}>
                    {t("peopleConfirm")}
                  </Button>
                ) : null}
                <Button size="sm" variant="ghost" disabled={pending} onClick={async () => { const r = await run(() => setStakeholderActiveAction({ id: o.id, active: !o.isActive })); if (r.ok) router.refresh(); }}>
                  {o.isActive ? t("peopleTurnOff") : t("peopleTurnOn")}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setEditing("new")}><Plus className="size-4" aria-hidden />{t("peopleAdd")}</Button>
        <NextLink step="owners" />
      </div>
      {editing ? <PersonDialog data={data} person={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function PersonDialog({ data, person, onClose }: { data: Data; person: Person | null; onClose: () => void }) {
  const t = useTranslations("business");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending } = useRunAction();
  const defaults: z.input<typeof ownerSchema> = person
    ? { id: person.id, name: person.name, nameGu: person.nameGu, role: person.role as never, phone: person.phone, email: person.email, address: person.address,
        effectiveFrom: person.effectiveFrom, effectiveTo: person.effectiveTo, ownershipPct: person.ownershipPct, profitSharePct: person.profitSharePct,
        lossSharePct: person.lossSharePct, agreedCapital: person.agreedCapital, managementAuthority: person.managementAuthority as never,
        financialAuthority: person.financialAuthority as never, linkedUserId: person.linkedUserId, notes: person.notes }
    : { name: "", role: "TO_BE_CONFIRMED", managementAuthority: "NONE", financialAuthority: "NONE" };
  const form = useForm<z.input<typeof ownerSchema>, unknown, z.output<typeof ownerSchema>>({ resolver: zodResolver(ownerSchema), defaultValues: defaults });
  const e = form.formState.errors;
  const onSubmit = form.handleSubmit(async (values) => {
    const r = await run(() => saveStakeholderAction(values), { success: t("peopleSaved") });
    if (r.ok) { onClose(); router.refresh(); }
    else applyFieldErrors(r, form.setError);
  });
  const roles = person && !data.roles.includes(person.role) ? [...data.roles, person.role] : data.roles;
  const input = (k: "name" | "nameGu" | "phone" | "email" | "address" | "effectiveFrom" | "effectiveTo" | "ownershipPct" | "profitSharePct" | "lossSharePct" | "agreedCapital", label: string, opts: { optional?: boolean; type?: string; mode?: "decimal" | "numeric" | "tel" | "email" } = {}) => (
    <TextField id={`p-${k}`} label={label} error={e[k]?.message} optional={opts.optional}>
      <Input id={`p-${k}`} type={opts.type ?? "text"} inputMode={opts.mode} lang={k === "nameGu" ? "gu" : undefined} aria-invalid={!!e[k]} {...form.register(k)} />
    </TextField>
  );
  const select = (k: "role" | "managementAuthority" | "financialAuthority" | "linkedUserId", label: string, options: { value: string; label: string }[]) => (
    <Field>
      <FieldLabel htmlFor={`p-${k}`}>{label}</FieldLabel>
      <Controller control={form.control} name={k} render={({ field }) => (
        <Select value={(field.value as string) || "__none"} onValueChange={(v) => field.onChange(v === "__none" ? "" : v)}>
          <SelectTrigger id={`p-${k}`} className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>{options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
        </Select>
      )} />
    </Field>
  );
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{person ? t("peopleEdit") : t("peopleAdd")}</DialogTitle>
          <DialogDescription>{t("help_owners")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate className="grid gap-6" id="person-form">
          <FieldGroup className="grid gap-4 sm:grid-cols-2">
            {input("name", t("name"))}
            {input("nameGu", t("nameGu"), { optional: true })}
            {select("role", t("role"), roles.map((r) => ({ value: r, label: t(`role_${r}` as never) })))}
            {select("linkedUserId", t("linkedUser"), [{ value: "__none", label: t("linkedUserNone") }, ...data.members.map((m) => ({ value: m.userId, label: m.name }))])}
            {input("effectiveFrom", t("effectiveFrom"), { optional: true, type: "date" })}
            {input("effectiveTo", t("effectiveTo"), { optional: true, type: "date" })}
          </FieldGroup>
          <FieldSet>
            <FieldLegend>{t("sharesTitle")}</FieldLegend>
            <FieldDescription>{t("sharesNote")}</FieldDescription>
            <FieldGroup className="grid gap-4 sm:grid-cols-2">
              {input("ownershipPct", t("ownershipPct"), { optional: true, mode: "decimal" })}
              {input("agreedCapital", t("agreedCapital"), { optional: true, mode: "decimal" })}
              {input("profitSharePct", t("profitSharePct"), { optional: true, mode: "decimal" })}
              {input("lossSharePct", t("lossSharePct"), { optional: true, mode: "decimal" })}
            </FieldGroup>
          </FieldSet>
          <FieldSet>
            <FieldLegend>{t("authorityTitle")}</FieldLegend>
            <FieldGroup className="grid gap-4 sm:grid-cols-2">
              {select("managementAuthority", t("managementAuthority"), AUTHORITY.map((a) => ({ value: a, label: t(`authority_${a}`) })))}
              {select("financialAuthority", t("financialAuthority"), AUTHORITY.map((a) => ({ value: a, label: t(`authority_${a}`) })))}
            </FieldGroup>
          </FieldSet>
          <FieldSet>
            <FieldLegend>{t("contactTitle")}</FieldLegend>
            <FieldGroup className="grid gap-4 sm:grid-cols-2">
              {input("phone", t("phone"), { optional: true, type: "tel", mode: "tel" })}
              {input("email", t("email"), { optional: true, type: "email", mode: "email" })}
              <div className="sm:col-span-2">{input("address", t("address"), { optional: true })}</div>
              <div className="sm:col-span-2">
                <TextField id="p-notes" label={t("notes")} optional error={e.notes?.message}><Textarea id="p-notes" rows={2} {...form.register("notes")} /></TextField>
              </div>
            </FieldGroup>
          </FieldSet>
        </form>
        <DialogFooter>
          <Button variant="outline" type="button" onClick={onClose}>{tc("cancel")}</Button>
          <Button type="submit" form="person-form" disabled={pending}>{pending ? tc("saving") : tc("save")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 4. GST ------------------------------------------------------------------------------------- */

const GST = ["UNDECIDED", "NONE", "REGULAR", "COMPOSITION"] as const;

function GstStep({ data, canEdit }: { data: Data; canEdit: boolean }) {
  const t = useTranslations("business");
  const tc = useTranslations("common");
  const msg = useMessage();
  const router = useRouter();
  const { run, pending } = useRunAction();
  const [status, setStatus] = useState<(typeof GST)[number] | null>((data.gst?.status as (typeof GST)[number]) ?? null);
  const [gstin, setGstin] = useState(data.gst?.gstin ?? "");
  const [error, setError] = useState<string | null>(null);
  const registered = status === "REGULAR" || status === "COMPOSITION";
  const save = async () => {
    if (!status) return;
    setError(null);
    const r = await run(() => setGstStatusAction(registered ? { status, gstin } : { status }), { success: t("gstSaved") });
    if (r.ok) router.push("/settings/business?step=year");
    else if (r.error.fieldErrors?.gstin) setError(r.error.fieldErrors.gstin[0] ?? null);
  };
  return (
    <div className="grid gap-4">
      <Choice name="gst" label={t("step_gst")} value={status} onChange={setStatus} disabled={!canEdit} options={GST.map((g) => ({ value: g, label: t(`gst_${g}`) }))} />
      {status === "UNDECIDED" ? <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">{t("gst_undecidedNote")}</p> : null}
      {registered ? (
        <Field data-invalid={!!error} className="max-w-sm">
          <FieldLabel htmlFor="gstin">{t("gstin")}</FieldLabel>
          <Input id="gstin" className="uppercase" value={gstin} maxLength={15} onChange={(ev) => setGstin(ev.target.value)} aria-invalid={!!error} />
          {error ? <FieldError>{msg(error)}</FieldError> : null}
        </Field>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {canEdit ? <Button onClick={save} disabled={pending || !status}>{pending ? tc("saving") : t("saveContinue")}</Button> : null}
        <NextLink step="gst" />
      </div>
    </div>
  );
}

/** 5. Financial year --------------------------------------------------------------------------- */

function YearStep({ data, canEdit }: { data: Data; canEdit: boolean }) {
  const t = useTranslations("business");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const { run, pending } = useRunAction();
  const monthName = (m: number) => new Intl.DateTimeFormat(locale === "gu" ? "gu-IN" : "en-IN", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2026, m - 1, 1)));
  const [month, setMonth] = useState<string>(data.fyMonth ? String(data.fyMonth) : "");
  const [year, setYear] = useState<string>(data.suggestedStartYear ? String(data.suggestedStartYear) : "");
  const years = data.suggestedStartYear ? Array.from({ length: 8 }, (_, i) => data.suggestedStartYear! - 6 + i) : [];
  const locked = data.status.activated;
  return (
    <div className="grid gap-6">
      <div className="grid gap-3 sm:max-w-sm">
        <Field>
          <FieldLabel htmlFor="fy-month">{t("fyMonth")}</FieldLabel>
          <Select value={month} onValueChange={setMonth} disabled={!canEdit || locked}>
            <SelectTrigger id="fy-month" className="w-full"><SelectValue placeholder={t("fyMonth")} /></SelectTrigger>
            <SelectContent>{Array.from({ length: 12 }, (_, i) => i + 1).map((m) => <SelectItem key={m} value={String(m)}>{monthName(m)}</SelectItem>)}</SelectContent>
          </Select>
          <FieldDescription>{t("suggestion", { value: monthName(4) })}</FieldDescription>
        </Field>
        {canEdit && !locked ? (
          <div>
            <Button variant="outline" disabled={pending || !month || month === String(data.fyMonth ?? "")}
              onClick={async () => { const r = await run(() => setFyStartMonthAction({ month: Number(month) }), { success: t("fyMonthSaved") }); if (r.ok) router.refresh(); }}>
              {tc("save")}
            </Button>
          </div>
        ) : null}
      </div>
      <div className="grid gap-3">
        <h3 className="text-sm font-medium">{t("fyYears")}</h3>
        {data.years.length ? (
          <ul className="flex flex-wrap gap-2">{data.years.map((y) => <li key={y.id}><StatusBadge tone="success">{y.label} · {formatBusinessDate(y.start)} – {formatBusinessDate(y.end)}</StatusBadge></li>)}</ul>
        ) : <p className="text-sm text-muted-foreground">{data.fyMonth ? t("fyNone") : t("fyMonthFirst")}</p>}
        {canEdit && data.fyMonth ? (
          <div className="flex flex-wrap items-end gap-2">
            <Field className="w-40">
              <FieldLabel htmlFor="fy-year">{t("fyStartYear")}</FieldLabel>
              <Select value={year} onValueChange={setYear}>
                <SelectTrigger id="fy-year" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{years.map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Button disabled={pending || !year} onClick={async () => { const r = await run(() => createFiscalYearAction({ startYear: Number(year) }), { success: t("fyCreated") }); if (r.ok) router.refresh(); }}>
              {t("fyCreate")}
            </Button>
          </div>
        ) : null}
      </div>
      <div><NextLink step="year" /></div>
    </div>
  );
}

/** 6. Cash and bank ---------------------------------------------------------------------------- */

const BANK_KINDS = ["CURRENT", "SAVINGS", "OVERDRAFT", "CASH_CREDIT", "OTHER"] as const;

function MoneyStep({ data, canEdit }: { data: Data; canEdit: boolean }) {
  const t = useTranslations("business");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending } = useRunAction();
  const form = useForm<z.input<typeof moneyAccountSchema>, unknown, z.output<typeof moneyAccountSchema>>({
    resolver: zodResolver(moneyAccountSchema), defaultValues: { kind: "BANK", name: "", bankName: "", branch: "", bankKind: "CURRENT", accountLast4: "", ifsc: "" },
  });
  const e = form.formState.errors;
  const kind = useWatch({ control: form.control, name: "kind" });
  const onSubmit = form.handleSubmit(async (values) => {
    const r = await run(() => createMoneyAccountAction(values), { success: t("moneyAdded") });
    if (r.ok) { form.reset(); router.refresh(); }
    else applyFieldErrors(r, form.setError);
  });
  return (
    <div className="grid gap-6">
      {data.money.length ? (
        <ul className="grid gap-2">
          {data.money.map((a) => (
            <li key={a.id} className="flex items-center gap-3 rounded-lg border p-3">
              {a.groupKey === "cash" ? <Wallet className="size-5 text-muted-foreground" aria-hidden /> : <Landmark className="size-5 text-muted-foreground" aria-hidden />}
              <div className="min-w-0">
                <p className="truncate font-medium">{a.name}</p>
                <p className="text-xs text-muted-foreground">{a.groupKey === "cash" ? t("money_CASH") : [a.bankName, a.last4 && `•••• ${a.last4}`].filter(Boolean).join(" · ")}</p>
              </div>
            </li>
          ))}
        </ul>
      ) : <EmptyState icon={Wallet} title={t("moneyEmpty")} />}
      {!data.chart ? <p className="text-sm text-muted-foreground">{t("moneyNeedsChart")}</p> : canEdit ? (
        <form onSubmit={onSubmit} noValidate className="grid gap-4 rounded-lg border p-4">
          <h3 className="text-sm font-medium">{t("moneyAdd")}</h3>
          <FieldGroup className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="m-kind">{t("moneyKind")}</FieldLabel>
              <Controller control={form.control} name="kind" render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id="m-kind" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="BANK">{t("money_BANK")}</SelectItem><SelectItem value="CASH">{t("money_CASH")}</SelectItem></SelectContent>
                </Select>
              )} />
            </Field>
            <TextField id="m-name" label={t("moneyName")} error={e.name?.message}><Input id="m-name" aria-invalid={!!e.name} {...form.register("name")} /></TextField>
            {kind === "BANK" ? (
              <>
                <TextField id="m-bank" label={t("bankName")} error={e.bankName?.message}><Input id="m-bank" aria-invalid={!!e.bankName} {...form.register("bankName")} /></TextField>
                <TextField id="m-branch" label={t("branch")} optional><Input id="m-branch" {...form.register("branch")} /></TextField>
                <Field>
                  <FieldLabel htmlFor="m-bkind">{t("bankKind")}</FieldLabel>
                  <Controller control={form.control} name="bankKind" render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger id="m-bkind" className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>{BANK_KINDS.map((k) => <SelectItem key={k} value={k}>{t(`bankKind_${k}`)}</SelectItem>)}</SelectContent>
                    </Select>
                  )} />
                </Field>
                <TextField id="m-last4" label={t("last4")} optional error={e.accountLast4?.message}><Input id="m-last4" inputMode="numeric" maxLength={4} aria-invalid={!!e.accountLast4} {...form.register("accountLast4")} /></TextField>
                <TextField id="m-ifsc" label={t("ifsc")} optional error={e.ifsc?.message}><Input id="m-ifsc" className="uppercase" maxLength={11} aria-invalid={!!e.ifsc} {...form.register("ifsc")} /></TextField>
              </>
            ) : null}
          </FieldGroup>
          <div><Button type="submit" disabled={pending}><Plus className="size-4" aria-hidden />{pending ? tc("saving") : tc("create")}</Button></div>
        </form>
      ) : null}
      <div><NextLink step="money" /></div>
    </div>
  );
}

/** 7. Account list ------------------------------------------------------------------------------ */

function AccountsStep({ data, canCreate, canApprove }: { data: Data; canCreate: boolean; canApprove: boolean }) {
  const t = useTranslations("business");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending } = useRunAction();
  const ready = data.structureDecided && data.gst && data.gst.status !== "UNDECIDED";
  const form = useForm<z.input<typeof chartApprovalSchema>, unknown, z.output<typeof chartApprovalSchema>>({
    resolver: zodResolver(chartApprovalSchema), defaultValues: { approvedByName: "", approvedOn: data.today, reference: "" },
  });
  const e = form.formState.errors;
  const onApprove = form.handleSubmit(async (values) => {
    const r = await run(() => recordChartApprovalAction(values), { success: t("approvalRecorded") });
    if (r.ok) router.refresh();
    else applyFieldErrors(r, form.setError);
  });
  return (
    <div className="grid gap-6">
      {!data.chart ? (
        <div className="grid gap-3">
          {!ready ? <p className="text-sm text-muted-foreground">{t("chartBlocked")}</p> : (
            <>
              <p className="text-sm">{t("chartDraft", { type: t(`structure_${data.legalStructure}` as never) })}</p>
              <p className="text-sm text-muted-foreground">{t("chartDraftNote")} {t("chartNoEntries")}</p>
              {canCreate ? <div><Button disabled={pending} onClick={async () => { const r = await run(() => provisionChartAction({ includeOptional: [] }), { success: t("chartCreated") }); if (r.ok) router.refresh(); }}>{t("chartCreate")}</Button></div> : null}
            </>
          )}
        </div>
      ) : (
        <div className="grid gap-2 rounded-lg border p-4">
          <p className="font-medium">{t("chartDraft", { type: t(`structure_${data.chart.templateKey}` as never) })}</p>
          <p className="text-sm text-muted-foreground">{t("chartCount", { count: data.chart.accounts })}</p>
          {!data.approval ? <p className="text-sm text-muted-foreground">{t("chartDraftNote")}</p> : null}
        </div>
      )}
      {data.chart ? (
        <div className="grid gap-3">
          <h3 className="text-sm font-medium">{t("approvalTitle")}</h3>
          {data.approval ? (
            <StatusBadge tone="success">{t("approvalDone", { name: data.approval.approvedByName, date: formatBusinessDate(data.approval.approvedOn) })}</StatusBadge>
          ) : canApprove ? (
            <form onSubmit={onApprove} noValidate className="grid gap-4 sm:max-w-lg">
              <p className="text-sm text-muted-foreground">{t("approvalOnlyAfterReview")}</p>
              <TextField id="ca-name" label={t("approvalName")} error={e.approvedByName?.message}><Input id="ca-name" aria-invalid={!!e.approvedByName} {...form.register("approvedByName")} /></TextField>
              <TextField id="ca-date" label={t("approvalDate")} error={e.approvedOn?.message}><Input id="ca-date" type="date" max={data.today} {...form.register("approvedOn")} /></TextField>
              <TextField id="ca-ref" label={t("approvalRef")} optional><Input id="ca-ref" {...form.register("reference")} /></TextField>
              <div><Button type="submit" disabled={pending}>{pending ? tc("saving") : t("approvalRecord")}</Button></div>
            </form>
          ) : null}
        </div>
      ) : null}
      <div><NextLink step="accounts" /></div>
    </div>
  );
}

/** 8. Old records ------------------------------------------------------------------------------- */

const SOURCE_KINDS = ["EXCEL", "CSV", "GOOGLE_SHEETS_EXPORT", "TALLY_EXPORT", "OTHER_SOFTWARE_EXPORT", "HANDWRITTEN_TRANSCRIBED", "WHATSAPP", "BANK_STATEMENT", "RECEIPTS_INVOICES", "MANUAL_ENTRY"] as const;

function HistoryStep({ data, canEdit }: { data: Data; canEdit: boolean }) {
  const t = useTranslations("business");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending } = useRunAction();
  const [open, setOpen] = useState(false);
  const form = useForm<z.input<typeof sourceSchema>, unknown, z.output<typeof sourceSchema>>({
    resolver: zodResolver(sourceSchema), defaultValues: { kind: "EXCEL", name: "", description: "", coversFrom: "", coversTo: "", custodian: "" },
  });
  const e = form.formState.errors;
  const onSubmit = form.handleSubmit(async (values) => {
    const r = await run(() => registerSourceAction(values), { success: t("sourceAdded") });
    if (r.ok) { form.reset(); setOpen(false); router.refresh(); }
    else applyFieldErrors(r, form.setError);
  });
  const m = data.migration;
  return (
    <div className="grid gap-6">
      <div className="grid gap-1 rounded-lg border p-4">
        <p className="text-sm font-medium">{t("planTitle")}</p>
        <p className="text-sm text-muted-foreground">
          {m ? (m.strategy === "FULL_HISTORY" ? t("plan_FULL_HISTORY") : t(m.strategy === "HYBRID" ? "plan_HYBRID" : "plan_OPENING_AT_CUTOVER", { date: formatBusinessDate(m.cutoverDate) })) : t("planPending")}
        </p>
      </div>
      <div className="grid gap-3">
        <h3 className="text-sm font-medium">{t("sourcesTitle")}</h3>
        {data.sources.length ? (
          <ul className="grid gap-2">
            {data.sources.map((s) => (
              <li key={s.id} className="grid gap-1 rounded-lg border p-3">
                <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{s.name}</span><StatusBadge tone="neutral">{t(`source_${s.kind}`)}</StatusBadge></div>
                {s.description ? <p className="text-sm text-muted-foreground">{s.description}</p> : null}
                <p className="text-xs text-muted-foreground">
                  {[s.coversFrom && `${t("coversFrom")} ${formatBusinessDate(s.coversFrom)}`, s.coversTo && `${t("coversTo")} ${formatBusinessDate(s.coversTo)}`,
                    s.custodian && `${t("custodian")}: ${s.custodian}`, t("sourceBatches", { count: s.batches })].filter(Boolean).join(" · ")}
                </p>
              </li>
            ))}
          </ul>
        ) : <EmptyState icon={FileStack} title={t("sourcesEmpty")} />}
      </div>
      {canEdit ? (open ? (
        <form onSubmit={onSubmit} noValidate className="grid gap-4 rounded-lg border p-4">
          <FieldGroup className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="s-kind">{t("sourceKind")}</FieldLabel>
              <Controller control={form.control} name="kind" render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id="s-kind" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>{SOURCE_KINDS.map((k) => <SelectItem key={k} value={k}>{t(`source_${k}`)}</SelectItem>)}</SelectContent>
                </Select>
              )} />
            </Field>
            <TextField id="s-name" label={t("sourceName")} error={e.name?.message}><Input id="s-name" aria-invalid={!!e.name} {...form.register("name")} /></TextField>
            <div className="sm:col-span-2"><TextField id="s-desc" label={t("sourceDescription")} optional><Textarea id="s-desc" rows={2} {...form.register("description")} /></TextField></div>
            <TextField id="s-from" label={t("coversFrom")} optional><Input id="s-from" type="date" {...form.register("coversFrom")} /></TextField>
            <TextField id="s-to" label={t("coversTo")} optional><Input id="s-to" type="date" {...form.register("coversTo")} /></TextField>
            <TextField id="s-cust" label={t("custodian")} optional><Input id="s-cust" {...form.register("custodian")} /></TextField>
          </FieldGroup>
          <div className="flex gap-2">
            <Button type="submit" disabled={pending}>{pending ? tc("saving") : tc("save")}</Button>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>{tc("cancel")}</Button>
          </div>
        </form>
      ) : <div><Button variant="outline" onClick={() => setOpen(true)}><Plus className="size-4" aria-hidden />{t("sourceAdd")}</Button></div>) : null}
      <div><NextLink step="history" /></div>
    </div>
  );
}

/** 9. Review and switch on --------------------------------------------------------------------- */

function ReviewStep({ data, canActivate }: { data: Data; canActivate: boolean }) {
  const t = useTranslations("business");
  const router = useRouter();
  const { run, pending } = useRunAction();
  const s = data.status;
  return (
    <div className="grid gap-6">
      <ul className="grid gap-2">
        {SETUP_STEPS.filter((x) => x !== "review").map((x) => (
          <li key={x} className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="grid gap-1">
              <Link href={`/settings/business?step=${x}`} className="font-medium underline-offset-4 hover:underline">{t(`step_${x}`)}</Link>
              <StepMeta s={s.steps[x]} />
            </div>
            <StateBadge s={s.steps[x]} />
          </li>
        ))}
      </ul>
      <div className="grid gap-2">
        <h3 className="text-sm font-medium">{t("gatesTitle")}</h3>
        <ul className="grid gap-1.5 text-sm">
          {(["G1", "G3", "G4", "G6"] as const).map((g) => (
            <li key={g} className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2">{s.gates[g] ? <Check className="size-4 text-success" aria-hidden /> : <CircleDashed className="size-4 text-muted-foreground" aria-hidden />}{t(`gate_${g}`)}</span>
              <StatusBadge tone={s.gates[g] ? "success" : "neutral"}>{s.gates[g] ? t("gateOpen") : t("gateClosed")}</StatusBadge>
            </li>
          ))}
        </ul>
      </div>
      <p className="text-sm text-muted-foreground">{t("otherFeatures")}</p>
      {s.activated ? (
        <StatusBadge tone="success">{t("activated")}</StatusBadge>
      ) : !s.activation.ready ? (
        <p className="text-sm text-muted-foreground">{t("notReady")}</p>
      ) : canActivate ? (
        <ConfirmDialog
          trigger={<Button disabled={pending}>{t("activate")}</Button>}
          title={t("activateTitle")}
          description={t("activateBody")}
          confirmLabel={t("activate")}
          onConfirm={async () => { const r = await run(() => activateAccountingAction({}), { success: t("activated") }); if (r.ok) router.refresh(); }}
        />
      ) : null}
    </div>
  );
}

"use client";

import { useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { toast } from "sonner";
import { useRouter } from "@/i18n/navigation";
import { createPartyAction, updatePartyAction } from "@/features/parties/actions";
import { PARTY_KINDS_PHASE2, partySchema } from "@/modules/parties/schemas";
import { useRunAction } from "@/components/app/use-run-action";
import { TextField, applyFieldErrors } from "@/components/app/form-bits";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

type FormIn = z.input<typeof partySchema>;
type FormOut = z.output<typeof partySchema>;
type Match = { id: string; code: string; name: string; nameGu: string | null; phone: string | null; isActive: boolean };

/** Add or change a party. Likely duplicates are shown before anything is saved. */
export function PartyForm({ initial, edit }: { initial?: FormIn; edit?: { id: string; version: number } }) {
  const t = useTranslations("parties");
  const tc = useTranslations("common");
  const locale = useLocale();
  const id = useId();
  const router = useRouter();
  const { run, pending } = useRunAction();
  const [matches, setMatches] = useState<Match[] | null>(null);
  const [showTax, setShowTax] = useState(!!(initial?.gstin || initial?.pan || initial?.bankAccountNo));
  const form = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(partySchema),
    defaultValues: initial ?? { name: "", nameGu: "", kinds: [], phone: "", altPhone: "", email: "", contactPerson: "", addressLine: "", city: "", state: "", pincode: "", gstin: "", pan: "", bankName: "", bankAccountNo: "", bankIfsc: "", notes: "", confirmDuplicate: false },
  });
  const e = form.formState.errors;

  const save = async (values: FormOut) => {
    const r = await run(() => (edit ? updatePartyAction({ id: edit.id, version: edit.version, data: values }) : createPartyAction(values)));
    if (!r.ok) { applyFieldErrors(r, form.setError); return; }
    if (r.data.status === "POSSIBLE_DUPLICATE") { setMatches(r.data.matches); return; }
    toast.success(edit ? t("saved") : t("added", { code: r.data.code }));
    setMatches(null);
    router.push(`/parties/${r.data.id}`);
    router.refresh();
  };
  const onSubmit = form.handleSubmit((v) => save({ ...v, confirmDuplicate: false }));
  const nameOf = (m: Match) => (locale === "gu" && m.nameGu ? m.nameGu : m.name);

  return (
    <form onSubmit={onSubmit} noValidate className="grid grid-cols-1 gap-5">
      <Card>
        <CardHeader><CardTitle className="text-base">{t("basic")}</CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <TextField id={`${id}-name`} label={t("name")} error={e.name?.message}>
            <Input id={`${id}-name`} autoComplete="organization" aria-invalid={!!e.name} {...form.register("name")} />
          </TextField>
          <TextField id={`${id}-namegu`} label={t("nameGu")} optional><Input id={`${id}-namegu`} lang="gu" {...form.register("nameGu")} /></TextField>
          <div className="sm:col-span-2">
            <fieldset className="grid gap-2" aria-invalid={!!e.kinds}>
              <legend className="mb-1 text-sm font-medium">{t("kinds")}</legend>
              <Controller control={form.control} name="kinds" render={({ field }) => (
                <div className="flex flex-wrap gap-2">
                  {PARTY_KINDS_PHASE2.map((k) => {
                    const on = (field.value ?? []).includes(k);
                    return (
                      <button key={k} type="button" aria-pressed={on}
                        onClick={() => field.onChange(on ? field.value!.filter((x) => x !== k) : [...(field.value ?? []), k])}
                        className={cn("min-h-11 rounded-full border px-4 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50", on ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>
                        {t(`kind_${k}`)}
                      </button>
                    );
                  })}
                </div>
              )} />
              {e.kinds ? <p className="text-sm text-destructive">{t("kindRequired")}</p> : null}
            </fieldset>
          </div>
          <TextField id={`${id}-phone`} label={t("phone")} optional error={e.phone?.message}>
            <Input id={`${id}-phone`} type="tel" inputMode="numeric" autoComplete="tel" maxLength={10} aria-invalid={!!e.phone} {...form.register("phone")} />
          </TextField>
          <TextField id={`${id}-alt`} label={t("altPhone")} optional error={e.altPhone?.message}>
            <Input id={`${id}-alt`} type="tel" inputMode="numeric" maxLength={10} aria-invalid={!!e.altPhone} {...form.register("altPhone")} />
          </TextField>
          <TextField id={`${id}-contact`} label={t("contactPerson")} optional><Input id={`${id}-contact`} {...form.register("contactPerson")} /></TextField>
          <TextField id={`${id}-email`} label={t("email")} optional error={e.email?.message}>
            <Input id={`${id}-email`} type="email" autoComplete="email" aria-invalid={!!e.email} {...form.register("email")} />
          </TextField>
          <div className="sm:col-span-2">
            <TextField id={`${id}-addr`} label={t("address")} optional><Input id={`${id}-addr`} autoComplete="street-address" {...form.register("addressLine")} /></TextField>
          </div>
          <TextField id={`${id}-city`} label={t("city")} optional><Input id={`${id}-city`} {...form.register("city")} /></TextField>
          <TextField id={`${id}-state`} label={t("state")} optional><Input id={`${id}-state`} {...form.register("state")} /></TextField>
          <TextField id={`${id}-pin`} label={t("pincode")} optional error={e.pincode?.message}>
            <Input id={`${id}-pin`} inputMode="numeric" maxLength={6} aria-invalid={!!e.pincode} {...form.register("pincode")} />
          </TextField>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle className="text-base">{t("taxBank")}</CardTitle>
          {!showTax ? <Button type="button" variant="outline" size="sm" onClick={() => setShowTax(true)}>{t("addTaxBank")}</Button> : null}
        </CardHeader>
        {showTax ? (
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <p className="text-sm text-muted-foreground sm:col-span-2">{t("taxBankNote")}</p>
            <TextField id={`${id}-gstin`} label={t("gstin")} optional error={e.gstin?.message}>
              <Input id={`${id}-gstin`} className="uppercase" maxLength={15} aria-invalid={!!e.gstin} {...form.register("gstin")} />
            </TextField>
            <TextField id={`${id}-pan`} label={t("pan")} optional error={e.pan?.message}>
              <Input id={`${id}-pan`} className="uppercase" maxLength={10} autoComplete="off" aria-invalid={!!e.pan} {...form.register("pan")} />
            </TextField>
            <TextField id={`${id}-bank`} label={t("bankName")} optional><Input id={`${id}-bank`} {...form.register("bankName")} /></TextField>
            <TextField id={`${id}-acno`} label={t("bankAccountNo")} optional error={e.bankAccountNo?.message}>
              <Input id={`${id}-acno`} inputMode="numeric" autoComplete="off" maxLength={20} aria-invalid={!!e.bankAccountNo} {...form.register("bankAccountNo")} />
            </TextField>
            <TextField id={`${id}-ifsc`} label={t("ifsc")} optional error={e.bankIfsc?.message}>
              <Input id={`${id}-ifsc`} className="uppercase" maxLength={11} aria-invalid={!!e.bankIfsc} {...form.register("bankIfsc")} />
            </TextField>
          </CardContent>
        ) : null}
      </Card>

      <Card>
        <CardContent className="pt-6">
          <TextField id={`${id}-notes`} label={t("notes")} optional><Textarea id={`${id}-notes`} rows={3} {...form.register("notes")} /></TextField>
        </CardContent>
      </Card>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" className="h-11" onClick={() => router.back()}>{tc("cancel")}</Button>
        <Button type="submit" className="h-11" disabled={pending}>{pending ? tc("saving") : tc("save")}</Button>
      </div>

      <Dialog open={!!matches} onOpenChange={(o) => { if (!o) setMatches(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("dupTitle")}</DialogTitle>
            <DialogDescription>{t("dupBody")}</DialogDescription>
          </DialogHeader>
          <ul className="grid gap-2 text-sm">
            {(matches ?? []).map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-2 rounded-md border p-2">
                <span className="min-w-0 truncate">{m.code} · {nameOf(m)}{m.phone ? ` · ${m.phone}` : ""}</span>
                {!m.isActive ? <span className="text-xs text-muted-foreground">{t("inactive")}</span> : null}
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setMatches(null)}>{t("dupBack")}</Button>
            <Button type="button" disabled={pending} onClick={form.handleSubmit((v) => save({ ...v, confirmDuplicate: true }))}>{t("dupContinue")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  );
}

"use client";

import { useId } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { useRouter } from "@/i18n/navigation";
import { createSiteAction, updateSiteAction } from "@/features/sites/actions";
import { SITE_CONTRACT_TYPES, SITE_PROJECT_TYPES, siteSchema } from "@/modules/sites/schemas";
import { useRunAction } from "@/components/app/use-run-action";
import { NativeSelect, TextField, applyFieldErrors } from "@/components/app/form-bits";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type FormIn = z.input<typeof siteSchema>;
type FormOut = z.output<typeof siteSchema>;
type Option = { id: string; code?: string; name: string; nameGu?: string | null };

/** Full site record. The contract amount is a record for people; nothing is posted from it. */
export function SiteForm({ initial, edit, clients, supervisors }: {
  initial: FormIn; edit?: { id: string; version: number }; clients: Option[]; supervisors: (Option & { isSupervisor: boolean })[];
}) {
  const t = useTranslations("sites");
  const tc = useTranslations("common");
  const locale = useLocale();
  const id = useId();
  const router = useRouter();
  const { run, pending } = useRunAction();
  const form = useForm<FormIn, unknown, FormOut>({ resolver: zodResolver(siteSchema), defaultValues: initial });
  const e = form.formState.errors;
  const nm = (o: Option) => (locale === "gu" && o.nameGu ? o.nameGu : o.name);
  const onSubmit = form.handleSubmit(async (values) => {
    const r = await run(() => (edit ? updateSiteAction({ id: edit.id, version: edit.version, data: values }) : createSiteAction(values)), { success: edit ? t("saved") : t("added") });
    if (!r.ok) { applyFieldErrors(r, form.setError); return; }
    router.push(`/sites/${r.data.id}`);
    router.refresh();
  });
  const f = (name: keyof FormIn, label: string, props: React.ComponentProps<typeof Input> = {}, optional = true) => (
    <TextField id={`${id}-${name}`} label={label} optional={optional} error={e[name]?.message as string | undefined}>
      <Input id={`${id}-${name}`} aria-invalid={!!e[name]} {...props} {...form.register(name)} />
    </TextField>
  );
  return (
    <form onSubmit={onSubmit} noValidate className="grid grid-cols-1 gap-5">
      <Card>
        <CardHeader><CardTitle className="text-base">{t("basic")}</CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {f("code", t("code"), { className: "uppercase", maxLength: 20, autoComplete: "off" }, false)}
          {f("name", t("name"), {}, false)}
          {f("nameGu", t("nameGu"), { lang: "gu" })}
          <TextField id={`${id}-client`} label={t("client")} optional error={e.clientPartyId?.message}>
            <NativeSelect id={`${id}-client`} className="h-9" aria-invalid={!!e.clientPartyId} {...form.register("clientPartyId")}>
              <option value="">{t("noClient")}</option>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.code} · {nm(c)}</option>)}
            </NativeSelect>
          </TextField>
          <TextField id={`${id}-ptype`} label={t("projectType")} optional>
            <NativeSelect id={`${id}-ptype`} className="h-9" {...form.register("projectType")}>
              <option value="">—</option>
              {SITE_PROJECT_TYPES.map((k) => <option key={k} value={k}>{t(`projectType_${k}`)}</option>)}
            </NativeSelect>
          </TextField>
          <TextField id={`${id}-sup`} label={t("supervisor")} optional error={e.supervisorMembershipId?.message} hint={t("supervisorHint")}>
            <NativeSelect id={`${id}-sup`} className="h-9" {...form.register("supervisorMembershipId")}>
              <option value="">{t("noSupervisor")}</option>
              {supervisors.map((s) => <option key={s.id} value={s.id}>{s.name}{s.isSupervisor ? ` (${t("supervisorRole")})` : ""}</option>)}
            </NativeSelect>
          </TextField>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">{t("contract")}</CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <p className="text-sm text-muted-foreground sm:col-span-2">{t("contractNote")}</p>
          <TextField id={`${id}-ctype`} label={t("contractType")} optional>
            <NativeSelect id={`${id}-ctype`} className="h-9" {...form.register("contractType")}>
              <option value="">—</option>
              {SITE_CONTRACT_TYPES.map((k) => <option key={k} value={k}>{t(`contractType_${k}`)}</option>)}
            </NativeSelect>
          </TextField>
          {f("contractAmount", t("contractAmount"), { inputMode: "decimal", autoComplete: "off" })}
          {f("contractDate", t("contractDate"), { type: "date" })}
          {f("retentionPct", t("retentionPct"), { inputMode: "decimal" })}
          {f("startDate", t("startDate"), { type: "date" })}
          {f("expectedEndDate", t("expectedEndDate"), { type: "date" })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">{t("location")}</CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">{f("addressLine", t("address"), { autoComplete: "street-address" })}</div>
          {f("city", t("city"))}
          {f("district", t("district"))}
          {f("state", t("state"))}
          {f("pincode", t("pincode"), { inputMode: "numeric", maxLength: 6 })}
          {f("latitude", t("latitude"), { inputMode: "decimal" })}
          {f("longitude", t("longitude"), { inputMode: "decimal" })}
          {f("contactName", t("contactName"))}
          {f("contactPhone", t("contactPhone"), { type: "tel", inputMode: "numeric", maxLength: 10 })}
          <div className="sm:col-span-2">
            <TextField id={`${id}-notes`} label={t("notes")} optional><Textarea id={`${id}-notes`} rows={3} {...form.register("notes")} /></TextField>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" className="h-11" onClick={() => router.back()}>{tc("cancel")}</Button>
        <Button type="submit" className="h-11" disabled={pending}>{pending ? tc("saving") : tc("save")}</Button>
      </div>
    </form>
  );
}

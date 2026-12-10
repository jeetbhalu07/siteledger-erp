"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { Plus } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { createMoneyAccountAction } from "@/features/business/actions";
import { moneyAccountSchema } from "@/features/business/schemas";
import { useRunAction } from "@/components/app/use-run-action";
import { NativeSelect, TextField, applyFieldErrors } from "@/components/app/form-bits";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

const BANK_KINDS = ["CURRENT", "SAVINGS", "OVERDRAFT", "CASH_CREDIT", "OTHER"] as const;

/** Adds a cash or bank account. There is no balance field: balances come only from recorded entries. */
export function MoneyAccountDialog() {
  const t = useTranslations("business");
  const tm = useTranslations("money");
  const tc = useTranslations("common");
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const { run, pending } = useRunAction();
  const form = useForm<z.input<typeof moneyAccountSchema>, unknown, z.output<typeof moneyAccountSchema>>({
    resolver: zodResolver(moneyAccountSchema),
    defaultValues: { kind: "BANK", name: "", nameGu: "", bankName: "", branch: "", bankKind: "CURRENT", accountLast4: "", ifsc: "" },
  });
  const e = form.formState.errors;
  const kind = useWatch({ control: form.control, name: "kind" });
  const onSubmit = form.handleSubmit(async (values) => {
    const r = await run(() => createMoneyAccountAction(values), { success: t("moneyAdded") });
    if (r.ok) { form.reset(); setOpen(false); router.refresh(); } else applyFieldErrors(r, form.setError);
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><Plus className="size-4" aria-hidden />{tm("add")}</Button></DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{tm("add")}</DialogTitle>
            <DialogDescription>{tm("addIntro")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField id={`${id}-kind`} label={t("moneyKind")}>
              <NativeSelect id={`${id}-kind`} className="h-9" {...form.register("kind")}>
                <option value="BANK">{t("money_BANK")}</option>
                <option value="CASH">{t("money_CASH")}</option>
              </NativeSelect>
            </TextField>
            <TextField id={`${id}-name`} label={t("moneyName")} error={e.name?.message}><Input id={`${id}-name`} aria-invalid={!!e.name} {...form.register("name")} /></TextField>
            <TextField id={`${id}-namegu`} label={tm("nameGu")} optional><Input id={`${id}-namegu`} lang="gu" {...form.register("nameGu")} /></TextField>
            {kind === "BANK" ? (
              <>
                <TextField id={`${id}-bank`} label={t("bankName")} error={e.bankName?.message}><Input id={`${id}-bank`} aria-invalid={!!e.bankName} {...form.register("bankName")} /></TextField>
                <TextField id={`${id}-branch`} label={t("branch")} optional><Input id={`${id}-branch`} {...form.register("branch")} /></TextField>
                <TextField id={`${id}-bkind`} label={t("bankKind")}>
                  <NativeSelect id={`${id}-bkind`} className="h-9" {...form.register("bankKind")}>
                    {BANK_KINDS.map((k) => <option key={k} value={k}>{t(`bankKind_${k}`)}</option>)}
                  </NativeSelect>
                </TextField>
                <TextField id={`${id}-last4`} label={t("last4")} optional error={e.accountLast4?.message}><Input id={`${id}-last4`} inputMode="numeric" maxLength={4} aria-invalid={!!e.accountLast4} {...form.register("accountLast4")} /></TextField>
                <TextField id={`${id}-ifsc`} label={t("ifsc")} optional error={e.ifsc?.message}><Input id={`${id}-ifsc`} className="uppercase" maxLength={11} aria-invalid={!!e.ifsc} {...form.register("ifsc")} /></TextField>
              </>
            ) : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>{tc("cancel")}</Button>
            <Button type="submit" disabled={pending}>{pending ? tc("saving") : tc("create")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

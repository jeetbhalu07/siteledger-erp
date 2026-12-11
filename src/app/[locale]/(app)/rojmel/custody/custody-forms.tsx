"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { Plus } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { createCustodyAccountAction, setCustodyPolicyAction } from "@/features/cash/actions";
import { custodyAccountSchema } from "@/modules/cash/schemas";
import { useRunAction } from "@/components/app/use-run-action";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { NativeSelect, TextField, applyFieldErrors } from "@/components/app/form-bits";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

type Member = { id: string; name: string; roles: { name: string; nameGu: string | null }[] };

/** Adds a cash account held by one member. It starts at zero: cash reaches it only by a "give cash" transfer. */
export function CustodyAccountDialog({ members, locale }: { members: Member[]; locale: string }) {
  const t = useTranslations("custody");
  const tc = useTranslations("common");
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const { run, pending } = useRunAction();
  const form = useForm<z.input<typeof custodyAccountSchema>, unknown, z.output<typeof custodyAccountSchema>>({
    resolver: zodResolver(custodyAccountSchema), defaultValues: { membershipId: "", name: "", nameGu: "" },
  });
  const e = form.formState.errors;
  const onSubmit = form.handleSubmit(async (values) => {
    const r = await run(() => createCustodyAccountAction(values), { success: t("added") });
    if (r.ok) { form.reset(); setOpen(false); router.refresh(); } else applyFieldErrors(r, form.setError);
  });
  const roleNames = (m: Member) => m.roles.map((r) => (locale === "gu" && r.nameGu ? r.nameGu : r.name)).join(", ");
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button className="h-11"><Plus className="size-4" aria-hidden />{t("add")}</Button></DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{t("add")}</DialogTitle>
            <DialogDescription>{t("addIntro")}</DialogDescription>
          </DialogHeader>
          <TextField id={`${id}-member`} label={t("holder")} error={e.membershipId?.message}>
            <NativeSelect id={`${id}-member`} className="h-11" aria-invalid={!!e.membershipId} {...form.register("membershipId")}>
              <option value="">{t("chooseHolder")}</option>
              {members.map((m) => <option key={m.id} value={m.id}>{m.name}{m.roles.length ? ` · ${roleNames(m)}` : ""}</option>)}
            </NativeSelect>
          </TextField>
          <TextField id={`${id}-name`} label={t("accountName")} error={e.name?.message} hint={t("accountNameHint")}>
            <Input id={`${id}-name`} className="h-11" aria-invalid={!!e.name} {...form.register("name")} />
          </TextField>
          <TextField id={`${id}-namegu`} label={t("accountNameGu")} optional>
            <Input id={`${id}-namegu`} className="h-11" lang="gu" {...form.register("nameGu")} />
          </TextField>
          <DialogFooter>
            <Button type="button" variant="outline" className="h-11" onClick={() => setOpen(false)}>{tc("cancel")}</Button>
            <Button type="submit" className="h-11" disabled={pending}>{pending ? tc("saving") : tc("create")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The owner's on/off switch for supervisor cash (doc 15 #9). Existing accounts and their history stay either way. */
export function CustodyPolicyToggle({ enabled }: { enabled: boolean }) {
  const t = useTranslations("custody");
  const router = useRouter();
  const { run, pending } = useRunAction();
  return (
    <ConfirmDialog title={enabled ? t("turnOffTitle") : t("turnOnTitle")} description={enabled ? t("turnOffBody") : t("turnOnBody")}
      confirmLabel={enabled ? t("turnOff") : t("turnOn")} destructive={enabled}
      trigger={<Button variant="outline" className="h-11" disabled={pending}>{enabled ? t("turnOff") : t("turnOn")}</Button>}
      onConfirm={async () => { const r = await run(() => setCustodyPolicyAction({ enabled: !enabled }), { success: t("policySaved") }); if (r.ok) router.refresh(); }} />
  );
}

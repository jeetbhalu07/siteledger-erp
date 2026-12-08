"use client";

import { useState } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { ShieldCheck, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { useMessage } from "@/components/app/use-message";
import { useRunAction } from "@/components/app/use-run-action";
import { usePathname, useRouter } from "@/i18n/navigation";
import { createUserAction } from "@/features/users/actions";
import { createUserSchema, type CreateUserInput } from "@/features/users/schemas";
import { TempPasswordDialog } from "./temp-password-dialog";

type RoleOption = { key: string; name: string; requiresMfa: boolean };

export function CreateUserDialog({ roles, openInitially }: { roles: RoleOption[]; openInitially: boolean }) {
  const t = useTranslations();
  const msg = useMessage();
  const router = useRouter();
  const pathname = usePathname();
  const { run, pending } = useRunAction();
  const [open, setOpen] = useState(openInitially);
  const [temp, setTemp] = useState<{ password: string; name: string } | null>(null);
  const form = useForm<CreateUserInput>({
    resolver: zodResolver(createUserSchema),
    defaultValues: { name: "", email: "", phone: "", roleKeys: [], allSites: false },
  });
  const { errors } = form.formState;

  function onOpenChange(o: boolean) {
    setOpen(o);
    if (!o && openInitially) router.replace(pathname);
  }

  const onSubmit = form.handleSubmit(async (values) => {
    const r = await run(() => createUserAction(values));
    if (!r.ok) {
      for (const [k, v] of Object.entries(r.error.fieldErrors ?? {})) form.setError(k as keyof CreateUserInput, { message: v[0] });
      return;
    }
    form.reset();
    onOpenChange(false);
    toast.success(t("users.created"));
    if (r.data.tempPassword) setTemp({ password: r.data.tempPassword, name: r.data.name });
    else toast.info(t("users.existingAdded"));
    router.refresh();
  });

  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <UserPlus />
        {t("users.add")}
      </Button>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <form onSubmit={onSubmit} className="grid gap-5" noValidate>
            <DialogHeader>
              <DialogTitle>{t("users.createTitle")}</DialogTitle>
              <DialogDescription>{t("users.createHelp")}</DialogDescription>
            </DialogHeader>
            <FieldGroup>
              <Field data-invalid={!!errors.name}>
                <FieldLabel htmlFor="cu-name">{t("users.name")}</FieldLabel>
                <Input id="cu-name" autoComplete="off" aria-invalid={!!errors.name} {...form.register("name")} />
                {errors.name ? <FieldError>{msg(errors.name.message)}</FieldError> : null}
              </Field>
              <Field data-invalid={!!errors.email}>
                <FieldLabel htmlFor="cu-email">{t("users.email")}</FieldLabel>
                <Input id="cu-email" type="email" inputMode="email" autoComplete="off" aria-invalid={!!errors.email} {...form.register("email")} />
                {errors.email ? <FieldError>{msg(errors.email.message)}</FieldError> : null}
              </Field>
              <Field data-invalid={!!errors.phone}>
                <FieldLabel htmlFor="cu-phone">
                  {t("users.phone")} <span className="font-normal text-muted-foreground">({t("common.optional")})</span>
                </FieldLabel>
                <Input id="cu-phone" type="tel" inputMode="tel" autoComplete="off" aria-invalid={!!errors.phone} {...form.register("phone")} />
                {errors.phone ? <FieldError>{msg(errors.phone.message)}</FieldError> : null}
              </Field>
              <FieldSet data-invalid={!!errors.roleKeys}>
                <FieldLegend variant="label">{t("users.roles")}</FieldLegend>
                <Controller
                  control={form.control}
                  name="roleKeys"
                  render={({ field }) => (
                    <div className="grid gap-2 sm:grid-cols-2">
                      {roles.map((r) => {
                        const checked = field.value.includes(r.key);
                        return (
                          <Label key={r.key} className="flex cursor-pointer items-center gap-2.5 rounded-lg border p-2.5 font-normal has-data-[state=checked]:border-primary has-data-[state=checked]:bg-primary/5">
                            <Checkbox
                              checked={checked}
                              onCheckedChange={(v) => field.onChange(v === true ? [...field.value, r.key] : field.value.filter((k) => k !== r.key))}
                            />
                            <span className="flex-1">{r.name}</span>
                            {r.requiresMfa ? <ShieldCheck className="size-4 text-muted-foreground" aria-label={t("roles.mfaRequired")} /> : null}
                          </Label>
                        );
                      })}
                    </div>
                  )}
                />
                {errors.roleKeys ? <FieldError>{msg(errors.roleKeys.message)}</FieldError> : null}
              </FieldSet>
              <Field orientation="horizontal">
                <Controller
                  control={form.control}
                  name="allSites"
                  render={({ field }) => <Switch id="cu-allsites" checked={field.value} onCheckedChange={field.onChange} />}
                />
                <div className="grid gap-1">
                  <FieldLabel htmlFor="cu-allsites">{t("users.allSites")}</FieldLabel>
                  <FieldDescription>{t("users.allSitesHelp")}</FieldDescription>
                </div>
              </Field>
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{t("common.cancel")}</Button>
              <Button type="submit" disabled={pending}>{pending ? t("common.saving") : t("common.create")}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <TempPasswordDialog value={temp?.password ?? null} name={temp?.name ?? ""} onClose={() => setTemp(null)} />
    </>
  );
}

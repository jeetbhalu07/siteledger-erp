"use client";

import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useMessage } from "@/components/app/use-message";
import { useRunAction } from "@/components/app/use-run-action";
import { useRouter } from "@/i18n/navigation";
import { updateOrganizationAction } from "@/features/organization/actions";
import { updateOrganizationSchema, type UpdateOrganizationInput } from "@/features/organization/schemas";
import type { z } from "zod";

type Output = z.output<typeof updateOrganizationSchema>;

export function OrganizationForm({ initial }: { initial: { name: string; nameGu: string; defaultLocale: "en" | "gu" } }) {
  const t = useTranslations();
  const msg = useMessage();
  const router = useRouter();
  const { run, pending } = useRunAction();
  const form = useForm<UpdateOrganizationInput, unknown, Output>({ resolver: zodResolver(updateOrganizationSchema), defaultValues: initial });
  const { errors, isDirty } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    const r = await run(() => updateOrganizationAction(values), { success: t("organization.updated") });
    if (r.ok) {
      form.reset({ name: r.data.name, nameGu: r.data.nameGu ?? "", defaultLocale: r.data.defaultLocale as "en" | "gu" });
      router.refresh();
    }
  });

  return (
    <form onSubmit={onSubmit} className="grid max-w-lg gap-5" noValidate>
      <FieldGroup>
        <Field data-invalid={!!errors.name}>
          <FieldLabel htmlFor="org-name">{t("organization.name")}</FieldLabel>
          <Input id="org-name" autoComplete="organization" aria-invalid={!!errors.name} {...form.register("name")} />
          {errors.name ? <FieldError>{msg(errors.name.message)}</FieldError> : null}
        </Field>
        <Field>
          <FieldLabel htmlFor="org-name-gu">
            {t("organization.nameGu")} <span className="font-normal text-muted-foreground">({t("common.optional")})</span>
          </FieldLabel>
          <Input id="org-name-gu" lang="gu" {...form.register("nameGu")} />
        </Field>
        <Field>
          <FieldLabel htmlFor="org-locale">{t("organization.defaultLanguage")}</FieldLabel>
          <Controller
            control={form.control}
            name="defaultLocale"
            render={({ field }) => (
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger id="org-locale" className="w-full sm:w-60">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="en">{t("preferences.english")}</SelectItem>
                  <SelectItem value="gu">{t("preferences.gujarati")}</SelectItem>
                </SelectContent>
              </Select>
            )}
          />
        </Field>
      </FieldGroup>
      <div>
        <Button type="submit" disabled={pending || !isDirty}>{pending ? t("common.saving") : t("common.save")}</Button>
      </div>
    </form>
  );
}

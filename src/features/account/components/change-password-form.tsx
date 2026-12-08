"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { useMessage } from "@/components/app/use-message";
import { useRunAction } from "@/components/app/use-run-action";
import { changePasswordAction } from "../actions";
import { changePasswordSchema, type ChangePasswordInput } from "../schemas";

export function ChangePasswordForm({ onDone }: { onDone?: () => void }) {
  const t = useTranslations("password");
  const msg = useMessage();
  const { run, pending } = useRunAction();
  const form = useForm<ChangePasswordInput>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { current: "", next: "", confirm: "" },
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    const r = await run(() => changePasswordAction(values), { success: t("changed") });
    if (r.ok) {
      form.reset();
      onDone?.();
    } else if (r.error.fieldErrors) {
      for (const [k, v] of Object.entries(r.error.fieldErrors)) {
        form.setError(k as keyof ChangePasswordInput, { message: v[0] });
      }
    }
  });

  const fields = [
    { name: "current", label: t("current"), auto: "current-password" },
    { name: "next", label: t("new"), auto: "new-password", help: t("help") },
    { name: "confirm", label: t("confirm"), auto: "new-password" },
  ] as const;

  return (
    <form onSubmit={onSubmit} className="grid max-w-md gap-4" noValidate>
      <FieldGroup>
        {fields.map((f) => (
          <Field key={f.name} data-invalid={!!errors[f.name]}>
            <FieldLabel htmlFor={`pw-${f.name}`}>{f.label}</FieldLabel>
            <Input id={`pw-${f.name}`} type="password" autoComplete={f.auto} aria-invalid={!!errors[f.name]} {...form.register(f.name)} />
            {"help" in f && !errors[f.name] ? <FieldDescription>{f.help}</FieldDescription> : null}
            {errors[f.name] ? <FieldError>{msg(errors[f.name]?.message)}</FieldError> : null}
          </Field>
        ))}
      </FieldGroup>
      <div>
        <Button type="submit" disabled={pending}>{pending ? t("change") + "…" : t("change")}</Button>
      </div>
    </form>
  );
}

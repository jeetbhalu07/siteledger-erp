"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { ShieldCheck } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { stepUpAction } from "@/features/account/actions";
import { useMessage } from "./use-message";

type StepUpApi = { request: () => Promise<boolean> };
const StepUpContext = createContext<StepUpApi | null>(null);

export function useStepUp(): StepUpApi {
  const ctx = useContext(StepUpContext);
  if (!ctx) throw new Error("StepUpProvider missing");
  return ctx;
}

/** Asks for the password (and 2FA code) again before sensitive actions. */
export function StepUpProvider({ totpEnabled, children }: { totpEnabled: boolean; children: ReactNode }) {
  const t = useTranslations();
  const msg = useMessage();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const request = useCallback(() => {
    setErrors({});
    setOpen(true);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  function close(ok: boolean) {
    setOpen(false);
    resolver.current?.(ok);
    resolver.current = null;
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setPending(true);
    const r = await stepUpAction({ password: String(form.get("password") ?? ""), code: String(form.get("code") ?? "") || undefined });
    setPending(false);
    if (r.ok) return close(true);
    const fe = r.error.fieldErrors ?? {};
    setErrors(Object.keys(fe).length ? Object.fromEntries(Object.entries(fe).map(([k, v]) => [k, msg(v[0])])) : { password: msg(r.error.messageKey) });
  }

  return (
    <StepUpContext.Provider value={{ request }}>
      {children}
      <Dialog open={open} onOpenChange={(o) => !o && close(false)}>
        <DialogContent className="sm:max-w-sm">
          <form onSubmit={onSubmit} className="grid gap-4">
            <DialogHeader>
              <div className="mb-1 flex size-9 items-center justify-center rounded-full bg-primary/10 text-primary">
                <ShieldCheck className="size-5" aria-hidden />
              </div>
              <DialogTitle>{t("security.stepUpTitle")}</DialogTitle>
              <DialogDescription>{t("security.stepUpHelp")}</DialogDescription>
            </DialogHeader>
            <FieldGroup>
              <Field data-invalid={!!errors.password}>
                <FieldLabel htmlFor="stepup-password">{t("auth.password")}</FieldLabel>
                <Input id="stepup-password" name="password" type="password" autoComplete="current-password" required autoFocus aria-invalid={!!errors.password} />
                {errors.password ? <FieldError>{errors.password}</FieldError> : null}
              </Field>
              {totpEnabled ? (
                <Field data-invalid={!!errors.code}>
                  <FieldLabel htmlFor="stepup-code">{t("auth.code")}</FieldLabel>
                  <Input id="stepup-code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required aria-invalid={!!errors.code} />
                  {errors.code ? <FieldError>{errors.code}</FieldError> : null}
                </Field>
              ) : null}
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => close(false)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? t("common.saving") : t("common.continue")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </StepUpContext.Provider>
  );
}

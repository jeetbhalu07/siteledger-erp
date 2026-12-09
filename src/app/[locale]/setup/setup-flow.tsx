"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CheckCircle2, KeyRound, ShieldCheck } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ChangePasswordForm } from "@/features/account/components/change-password-form";
import { TotpEnrollment } from "@/features/account/components/totp-enrollment";
import { cn } from "@/lib/utils";

export function SetupFlow({ mustChangePassword, mfaRequired }: { mustChangePassword: boolean; mfaRequired: boolean }) {
  const t = useTranslations("setup");
  const locale = useLocale();
  const [passwordDone, setPasswordDone] = useState(!mustChangePassword);
  const [mfaDone, setMfaDone] = useState(!mfaRequired);
  const steps = [
    ...(mustChangePassword ? [{ key: "password", icon: KeyRound, title: t("stepPassword"), done: passwordDone }] : []),
    ...(mfaRequired ? [{ key: "mfa", icon: ShieldCheck, title: t("stepMfa"), done: mfaDone }] : []),
  ];
  const current = steps.find((s) => !s.done)?.key ?? "done";

  return (
    <Card className="w-full max-w-xl shadow-sm">
      <CardHeader>
        <CardTitle className="text-xl"><h1>{current === "done" ? t("done") : t("title")}</h1></CardTitle>
        {current !== "done" ? <CardDescription>{t("subtitle")}</CardDescription> : null}
      </CardHeader>
      <CardContent className="grid gap-6">
        {steps.length > 1 ? (
          <ol className="flex gap-2">
            {steps.map((s, i) => (
              <li key={s.key} className={cn("flex flex-1 items-center gap-2 rounded-lg border px-3 py-2 text-sm", s.key === current && "border-primary bg-primary/5", s.done && "text-muted-foreground")}>
                {s.done ? <CheckCircle2 className="size-4 text-success" aria-hidden /> : <span className="tabular text-muted-foreground">{i + 1}</span>}
                <span className="truncate">{s.title}</span>
              </li>
            ))}
          </ol>
        ) : null}
        {current === "password" ? (
          <section className="grid gap-3">
            <p className="text-sm text-muted-foreground">{t("stepPasswordHelp")}</p>
            <ChangePasswordForm onDone={() => setPasswordDone(true)} />
          </section>
        ) : null}
        {current === "mfa" ? (
          <section className="grid gap-3">
            <p className="text-sm text-muted-foreground">{t("stepMfaHelp")}</p>
            <TotpEnrollment onDone={() => setMfaDone(true)} />
          </section>
        ) : null}
        {current === "done" ? (
          <div className="flex flex-col items-start gap-4">
            <CheckCircle2 className="size-10 text-success" aria-hidden />
            {/* Full navigation: the client router may still hold the earlier redirect to this page. */}
            <Button asChild>
              <a href={`/${locale}`}>{t("goHome")}</a>
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

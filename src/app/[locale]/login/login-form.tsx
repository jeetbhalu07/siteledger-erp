"use client";

import { useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { startLoginAction, verifyLoginAction, type LoginStepResult } from "@/features/auth/actions";

type ErrorState = { reason: string; minutes?: number } | null;

export function LoginForm() {
  const t = useTranslations("auth");
  const locale = useLocale();
  const [pending, start] = useTransition();
  const [challenge, setChallenge] = useState<string | null>(null);
  const [useRecovery, setUseRecovery] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<ErrorState>(null);

  function handle(r: LoginStepResult | undefined) {
    if (!r) return; // successful sign-in navigates away
    if (r.status === "mfa") {
      setChallenge(r.challengeToken);
      setError(null);
      return;
    }
    if (r.reason === "INVALID_CHALLENGE") {
      setChallenge(null);
      setCode("");
    }
    setError({ reason: r.reason, minutes: r.retryAfterMinutes });
  }

  function message(e: NonNullable<ErrorState>) {
    switch (e.reason) {
      case "LOCKED":
        return t("locked", { minutes: e.minutes ?? 15 });
      case "RATE_LIMITED":
        return t("rateLimited", { minutes: e.minutes ?? 1 });
      case "NO_ORGANIZATION":
        return t("noOrganization");
      case "INVALID_CODE":
        return t("invalidCode");
      case "INVALID_CHALLENGE":
        return t("challengeExpired");
      default:
        return t("invalidCredentials");
    }
  }

  function onPassword(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    start(async () => handle(await startLoginAction({ email: f.get("email"), password: f.get("password"), locale })));
  }

  function onCode(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!challenge) return;
    const f = new FormData(e.currentTarget);
    const payload = useRecovery
      ? { challengeToken: challenge, recoveryCode: String(f.get("recoveryCode") ?? ""), locale }
      : { challengeToken: challenge, code, locale };
    start(async () => handle(await verifyLoginAction(payload)));
  }

  const errorBox = error ? (
    <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
      {message(error)}
    </p>
  ) : null;

  return (
    <Card className="w-full max-w-sm shadow-sm">
      {!challenge ? (
        <>
          <CardHeader>
            <CardTitle className="text-xl"><h1>{t("loginTitle")}</h1></CardTitle>
            <CardDescription>{t("loginSubtitle")}</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={onPassword} className="grid gap-4" noValidate={false}>
              {errorBox}
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="email">{t("email")}</FieldLabel>
                  <Input id="email" name="email" type="email" autoComplete="username" inputMode="email" required autoFocus />
                </Field>
                <Field>
                  <FieldLabel htmlFor="password">{t("password")}</FieldLabel>
                  <Input id="password" name="password" type="password" autoComplete="current-password" required />
                </Field>
              </FieldGroup>
              <Button type="submit" size="lg" className="h-11 w-full sm:h-10" disabled={pending}>
                {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
                {pending ? t("signingIn") : t("signIn")}
              </Button>
            </form>
          </CardContent>
        </>
      ) : (
        <>
          <CardHeader>
            <CardTitle className="text-xl"><h1>{t("codeTitle")}</h1></CardTitle>
            <CardDescription>{useRecovery ? t("recoveryCode") : t("codeSubtitle")}</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={onCode} className="grid gap-4">
              {errorBox}
              {useRecovery ? (
                <Field>
                  <FieldLabel htmlFor="recoveryCode">{t("recoveryCode")}</FieldLabel>
                  <Input id="recoveryCode" name="recoveryCode" autoComplete="off" autoCapitalize="none" spellCheck={false} required autoFocus />
                </Field>
              ) : (
                <Field>
                  <FieldLabel htmlFor="otp" className="sr-only">{t("code")}</FieldLabel>
                  <InputOTP id="otp" maxLength={6} value={code} onChange={setCode} autoFocus inputMode="numeric" autoComplete="one-time-code" containerClassName="justify-center">
                    <InputOTPGroup>
                      {Array.from({ length: 6 }, (_, i) => (
                        <InputOTPSlot key={i} index={i} className="size-11 text-lg sm:size-10" />
                      ))}
                    </InputOTPGroup>
                  </InputOTP>
                </Field>
              )}
              <Button type="submit" size="lg" className="h-11 w-full sm:h-10" disabled={pending || (!useRecovery && code.length !== 6)}>
                {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
                {t("verify")}
              </Button>
              <div className="flex flex-col items-center gap-1">
                <Button type="button" variant="link" size="sm" onClick={() => { setUseRecovery((v) => !v); setError(null); }}>
                  {useRecovery ? t("useCode") : t("useRecovery")}
                </Button>
                <Button type="button" variant="link" size="sm" className="text-muted-foreground" onClick={() => { setChallenge(null); setCode(""); setError(null); }}>
                  {t("startOver")}
                </Button>
              </div>
            </form>
          </CardContent>
        </>
      )}
    </Card>
  );
}

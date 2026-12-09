"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { useMessage } from "@/components/app/use-message";
import { useRunAction } from "@/components/app/use-run-action";
import { beginTotpSetupAction, confirmTotpSetupAction } from "../actions";
import { RecoveryCodes } from "./recovery-codes";

type State = { step: "idle" } | { step: "scan"; secret: string; qr: string } | { step: "codes"; codes: string[] };

export function TotpEnrollment({ onDone }: { onDone: () => void }) {
  const t = useTranslations("mfa");
  const msg = useMessage();
  const { run, pending } = useRunAction();
  const [state, setState] = useState<State>({ step: "idle" });
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function begin() {
    const r = await run(() => beginTotpSetupAction({}));
    if (r.ok) setState({ step: "scan", secret: r.data.secret, qr: r.data.qrDataUrl });
  }

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    const r = await run(() => confirmTotpSetupAction({ code }));
    if (r.ok) setState({ step: "codes", codes: r.data.recoveryCodes });
    else {
      setError(msg(r.error.fieldErrors?.code?.[0] ?? r.error.messageKey));
      setCode("");
    }
  }

  if (state.step === "idle") {
    return (
      <div>
        <Button onClick={begin} disabled={pending}>{t("enable")}</Button>
      </div>
    );
  }
  if (state.step === "codes") return <RecoveryCodes codes={state.codes} onAcknowledge={onDone} />;

  return (
    <form onSubmit={confirm} className="grid gap-5">
      <div className="grid gap-4 sm:grid-cols-[auto_1fr] sm:items-center">
        {/* eslint-disable-next-line @next/next/no-img-element -- generated data URL */}
        <img src={state.qr} alt="" width={176} height={176} className="size-44 rounded-lg border bg-white p-2" />
        <div className="grid gap-2 text-sm">
          <p>{t("scan")}</p>
          <p className="text-muted-foreground">{t("manual")}</p>
          <code className="rounded-md bg-muted px-2 py-1 font-mono text-xs break-all select-all">{state.secret}</code>
        </div>
      </div>
      <Field data-invalid={!!error}>
        <FieldLabel htmlFor="enrol-otp">{t("enterCode")}</FieldLabel>
        <InputOTP id="enrol-otp" maxLength={6} value={code} onChange={(v) => { setCode(v); setError(null); }} inputMode="numeric" autoComplete="one-time-code">
          <InputOTPGroup>
            {Array.from({ length: 6 }, (_, i) => (
              <InputOTPSlot key={i} index={i} className="size-11 text-lg sm:size-10" />
            ))}
          </InputOTPGroup>
        </InputOTP>
        {error ? <FieldError>{error}</FieldError> : null}
      </Field>
      <div>
        <Button type="submit" disabled={pending || code.length !== 6}>{t("enable")}</Button>
      </div>
    </form>
  );
}

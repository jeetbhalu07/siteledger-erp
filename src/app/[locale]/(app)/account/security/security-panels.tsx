"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Laptop, Smartphone } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/app/status-badge";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { useRunAction } from "@/components/app/use-run-action";
import { useRouter } from "@/i18n/navigation";
import { formatDateTime } from "@/lib/dates";
import { ChangePasswordForm } from "@/features/account/components/change-password-form";
import { TotpEnrollment } from "@/features/account/components/totp-enrollment";
import { RecoveryCodes } from "@/features/account/components/recovery-codes";
import { disableTotpAction, regenerateRecoveryCodesAction, revokeSessionAction } from "@/features/account/actions";

type SessionRow = { id: string; createdAt: string; lastSeenAt: string; userAgent: string | null };

function describeDevice(ua: string | null): { label: string | null; mobile: boolean } {
  if (!ua) return { label: null, mobile: false };
  const mobile = /Android|iPhone|iPad|Mobile/u.test(ua);
  const browser = /Edg\//u.test(ua) ? "Edge" : /Chrome\//u.test(ua) ? "Chrome" : /Firefox\//u.test(ua) ? "Firefox" : /Safari\//u.test(ua) ? "Safari" : null;
  const os = /Android/u.test(ua) ? "Android" : /iPhone|iPad/u.test(ua) ? "iOS" : /Mac OS X/u.test(ua) ? "macOS" : /Windows/u.test(ua) ? "Windows" : /Linux/u.test(ua) ? "Linux" : null;
  const label = [browser, os].filter(Boolean).join(" · ");
  return { label: label || null, mobile };
}

export function SecurityPanels(props: {
  totpEnabled: boolean;
  recoveryCodesLeft: number;
  mfaRequiredByRole: boolean;
  passwordChangedAt: string;
  currentSessionId: string;
  sessions: SessionRow[];
}) {
  const t = useTranslations();
  const router = useRouter();
  const { run, pending } = useRunAction();
  const [enrolling, setEnrolling] = useState(false);
  const [newCodes, setNewCodes] = useState<string[] | null>(null);

  async function regenerate() {
    const r = await run(() => regenerateRecoveryCodesAction({}));
    if (r.ok) setNewCodes(r.data.recoveryCodes);
  }
  async function disable() {
    const r = await run(() => disableTotpAction({}), { success: t("mfa.disabled") });
    if (r.ok) router.refresh();
  }
  async function revoke(sessionId?: string) {
    const r = await run(() => revokeSessionAction(sessionId ? { sessionId } : { allOthers: true }), { success: t("security.revoked") });
    if (r.ok) router.refresh();
  }

  const others = props.sessions.filter((s) => s.id !== props.currentSessionId);

  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("security.passwordSection")}</CardTitle>
          <CardDescription className="tabular">{t("security.passwordChanged", { time: formatDateTime(props.passwordChangedAt) })}</CardDescription>
        </CardHeader>
        <CardContent>
          <ChangePasswordForm onDone={() => router.refresh()} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-3 text-base">
            {t("security.mfaSection")}
            <StatusBadge tone={props.totpEnabled ? "success" : "warning"}>{props.totpEnabled ? t("common.active") : t("common.inactive")}</StatusBadge>
          </CardTitle>
          <CardDescription>{props.totpEnabled ? t("mfa.enabled") : t("mfa.disabled")}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {newCodes ? (
            <RecoveryCodes codes={newCodes} onAcknowledge={() => { setNewCodes(null); router.refresh(); }} />
          ) : props.totpEnabled ? (
            <>
              <p className="text-sm text-muted-foreground">{t("mfa.remaining", { count: props.recoveryCodesLeft })}</p>
              <div className="flex flex-wrap gap-2">
                <ConfirmDialog
                  trigger={<Button variant="outline" disabled={pending}>{t("mfa.regenerate")}</Button>}
                  title={t("mfa.regenerate")}
                  description={t("mfa.regenerateConfirm")}
                  confirmLabel={t("common.continue")}
                  onConfirm={regenerate}
                />
                {props.mfaRequiredByRole ? null : (
                  <ConfirmDialog
                    trigger={<Button variant="destructive" disabled={pending}>{t("mfa.disable")}</Button>}
                    title={t("mfa.disable")}
                    description={t("mfa.disableConfirm")}
                    confirmLabel={t("mfa.disable")}
                    destructive
                    onConfirm={disable}
                  />
                )}
              </div>
              {props.mfaRequiredByRole ? <p className="text-sm text-muted-foreground">{t("mfa.requiredByRole")}</p> : null}
            </>
          ) : enrolling ? (
            <TotpEnrollment onDone={() => { setEnrolling(false); router.refresh(); }} />
          ) : (
            <div>
              <Button onClick={() => setEnrolling(true)}>{t("mfa.enable")}</Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("security.sessionsSection")}</CardTitle>
          <CardDescription>{t("security.sessionsHelp")}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <ul className="divide-y rounded-lg border">
            {props.sessions.map((s) => {
              const d = describeDevice(s.userAgent);
              const Icon = d.mobile ? Smartphone : Laptop;
              const current = s.id === props.currentSessionId;
              return (
                <li key={s.id} className="flex items-center gap-3 p-3">
                  <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                  <div className="grid min-w-0 flex-1 text-sm">
                    <span className="flex items-center gap-2 truncate font-medium">
                      {d.label ?? t("security.unknownDevice")}
                      {current ? <StatusBadge tone="success">{t("security.thisDevice")}</StatusBadge> : null}
                    </span>
                    <span className="text-xs text-muted-foreground tabular">
                      {t("security.lastActive", { time: formatDateTime(s.lastSeenAt) })} · {t("security.signedInAt", { time: formatDateTime(s.createdAt) })}
                    </span>
                  </div>
                  {!current ? (
                    <Button variant="ghost" size="sm" disabled={pending} onClick={() => void revoke(s.id)}>
                      {t("security.revoke")}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {others.length > 0 ? (
            <div>
              <ConfirmDialog
                trigger={<Button variant="outline" disabled={pending}>{t("security.revokeOthers")}</Button>}
                title={t("security.revokeOthers")}
                description={t("security.sessionsHelp")}
                confirmLabel={t("security.revokeOthers")}
                destructive
                onConfirm={() => revoke()}
              />
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

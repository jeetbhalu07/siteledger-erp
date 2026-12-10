"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { setPartyActiveAction } from "@/features/parties/actions";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { useRunAction } from "@/components/app/use-run-action";
import { Button } from "@/components/ui/button";

/** Makes a party inactive (kept with its history) or active again. */
export function PartyActive({ id, active }: { id: string; active: boolean }) {
  const t = useTranslations("parties");
  const router = useRouter();
  const { run, pending } = useRunAction();
  const go = async () => {
    const r = await run(() => setPartyActiveAction({ id, active: !active }), { success: active ? t("deactivated") : t("activated") });
    if (r.ok) router.refresh();
  };
  if (!active) return <Button variant="outline" className="h-11" disabled={pending} onClick={go}>{t("activate")}</Button>;
  return (
    <ConfirmDialog
      trigger={<Button variant="outline" className="h-11" disabled={pending}>{t("deactivate")}</Button>}
      title={t("deactivateTitle")} description={t("deactivateBody")} confirmLabel={t("deactivate")} onConfirm={go}
    />
  );
}

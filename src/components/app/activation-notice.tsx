import { getTranslations } from "next-intl/server";
import { Info } from "lucide-react";
import { Link } from "@/i18n/navigation";

/**
 * Shown on money screens while accounting is not switched on: nothing can be recorded yet, so figures are empty by
 * design (never placeholder numbers). Links to business setup for the people who can finish it.
 */
export async function ActivationNotice({ canSetup, children }: { canSetup: boolean; children?: React.ReactNode }) {
  const t = await getTranslations("accounting");
  return (
    <div role="status" className="flex gap-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
      <Info className="mt-0.5 size-4 shrink-0 text-warning-foreground dark:text-warning" aria-hidden />
      <div className="grid gap-1">
        <p className="font-medium">{t("notActiveTitle")}</p>
        <p className="text-muted-foreground">{children ?? t("notActiveBody")}</p>
        {canSetup ? <Link href="/settings/business?step=review" className="w-fit font-medium text-primary underline-offset-4 hover:underline">{t("openSetup")}</Link> : null}
      </div>
    </div>
  );
}

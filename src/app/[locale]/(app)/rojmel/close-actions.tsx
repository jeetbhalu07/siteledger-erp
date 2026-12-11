"use client";

import { useTranslations } from "next-intl";
import { CheckCheck, RotateCcw } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { reopenDayCloseAction, reviewDayCloseAction } from "@/features/cash/actions";
import { useRunAction } from "@/components/app/use-run-action";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { ReasonDialog } from "@/components/app/reason-dialog";
import { Button } from "@/components/ui/button";

/** Review (someone other than the counter, figures unchanged) and controlled reopening (reason, audited). */
export function CloseActions({ id, canReviewThis, canReopen }: { id: string; canReviewThis: boolean; canReopen: boolean }) {
  const t = useTranslations("rojmel");
  const router = useRouter();
  const { run, pending } = useRunAction();
  return (
    <div className="flex flex-wrap gap-2">
      {canReviewThis ? (
        <ConfirmDialog title={t("reviewTitle")} description={t("reviewBody")} confirmLabel={t("review")}
          trigger={<Button className="h-11" disabled={pending}><CheckCheck className="size-4" aria-hidden />{t("review")}</Button>}
          onConfirm={async () => { const r = await run(() => reviewDayCloseAction({ id, note: null }), { success: t("reviewed") }); if (r.ok) router.refresh(); }} />
      ) : null}
      {canReopen ? (
        <ReasonDialog title={t("reopenTitle")} description={t("reopenBody")} confirmLabel={t("reopen")} destructive
          trigger={<Button variant="outline" className="h-11" disabled={pending}><RotateCcw className="size-4" aria-hidden />{t("reopen")}</Button>}
          onConfirm={(reason) => run(() => reopenDayCloseAction({ id, reason }), { success: t("reopened") }).then((r) => { if (r.ok) router.refresh(); return r; })} />
      ) : null}
    </div>
  );
}

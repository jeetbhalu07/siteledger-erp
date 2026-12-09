"use client";

import { useTranslations } from "next-intl";
import { Lock, LockOpen } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { lockPeriodAction, reopenPeriodAction } from "@/features/accounting/actions";
import { useRunAction } from "@/components/app/use-run-action";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { ReasonDialog } from "@/components/app/reason-dialog";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";

type Month = { id: string; periodNo: number; label: string; start: string; end: string; status: string; entries: number; current: boolean };

/**
 * Months of one financial year. Locking stops new entries, changes and undo in that month (the database enforces it
 * too). Reopening needs a reason and a fresh password confirmation, and both are kept in the history.
 */
export function PeriodList({ months, yearClosed }: { months: Month[]; yearClosed: boolean }) {
  const t = useTranslations("periods");
  const router = useRouter();
  const { run, pending } = useRunAction();
  return (
    <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3" aria-label={t("months")}>
      {months.map((m) => (
        <li key={m.id} className="grid gap-2 rounded-lg border p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">{m.label}{m.current ? <span className="ml-2 text-xs font-normal text-muted-foreground">{t("thisMonth")}</span> : null}</span>
            <StatusBadge tone={m.status === "LOCKED" ? "warning" : "success"}>{t(`status_${m.status}` as never)}</StatusBadge>
          </div>
          <span className="text-xs text-muted-foreground">{t("entriesCount", { count: m.entries })}</span>
          {yearClosed ? null : m.status === "OPEN" ? (
            <ConfirmDialog
              title={t("lockTitle", { month: m.label })} description={t("lockBody")} confirmLabel={t("lock")}
              trigger={<Button variant="outline" size="sm" disabled={pending} className="w-fit"><Lock className="size-4" aria-hidden />{t("lock")}</Button>}
              onConfirm={async () => { const r = await run(() => lockPeriodAction({ periodId: m.id }), { success: t("locked", { month: m.label }) }); if (r.ok) router.refresh(); }}
            />
          ) : (
            <ReasonDialog
              title={t("reopenTitle", { month: m.label })} description={t("reopenBody")} confirmLabel={t("reopen")} destructive
              trigger={<Button variant="outline" size="sm" disabled={pending} className="w-fit"><LockOpen className="size-4" aria-hidden />{t("reopen")}</Button>}
              onConfirm={(reason) => run(() => reopenPeriodAction({ periodId: m.id, reason }), { success: t("reopened", { month: m.label }) }).then((r) => { if (r.ok) router.refresh(); return r; })}
            />
          )}
        </li>
      ))}
    </ul>
  );
}

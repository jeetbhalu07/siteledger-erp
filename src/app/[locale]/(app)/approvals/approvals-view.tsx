"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Check, CheckCheck, Paperclip, X } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import { approveEntryAction, returnEntryAction } from "@/features/accounting/actions";
import type { PendingApproval } from "@/features/approvals/queries";
import { useRunAction } from "@/components/app/use-run-action";
import { ReasonDialog } from "@/components/app/reason-dialog";
import { EmptyState } from "@/components/app/empty-state";
import { Amount } from "@/components/app/amount";
import { Button } from "@/components/ui/button";
import { formatBusinessDate } from "@/lib/dates";

/**
 * Entries waiting for approval (P2-M7). Approve or reject with a reason. Approving does not record the entry: someone
 * with recording rights records it afterwards (approval stays separate from the books). Own entries cannot be approved.
 */
export function ApprovalsView({ items, canPost }: { items: PendingApproval[]; canPost: boolean }) {
  const t = useTranslations("approvals");
  const te = useTranslations("entries");
  const locale = useLocale();
  const router = useRouter();
  const { run, pending } = useRunAction();
  const [busy, setBusy] = useState<string | null>(null);
  const nm = (x: { name: string; nameGu: string }) => (locale === "gu" && x.nameGu ? x.nameGu : x.name);

  if (!items.length) return <EmptyState icon={CheckCheck} title={t("empty")} />;
  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground" role="status">{t("count", { n: items.length })}{canPost ? "" : ` ${t("approveOnlyNote")}`}</p>
      <ul className="grid gap-3">
        {items.map((i) => (
          <li key={i.id} className="grid gap-3 rounded-xl border p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <Link href={`/entries/${i.id}`} className="grid min-w-0 gap-0.5 outline-none focus-visible:underline">
                <span className="font-medium">{i.category ? nm(i.category) : te(`intent_${i.intent}` as never)}</span>
                <span className="text-sm text-muted-foreground">{[formatBusinessDate(i.date), i.site, i.party ? nm(i.party) : null].filter(Boolean).join(" · ")}</span>
              </Link>
              <Amount value={i.amount} className="text-xl font-semibold" />
            </div>
            <div className="grid gap-1 text-sm">
              <span>{t("preparedBy", { name: i.preparedBy })}</span>
              <span className="text-muted-foreground">{i.byPolicy ? t("reasonAll") : t("reasonRules", { rules: i.rules.join(", ") })}</span>
              <span className="inline-flex items-center gap-1 text-muted-foreground"><Paperclip className="size-3.5" aria-hidden />{t("documents", { n: i.documents })}</span>
              {i.requireDocument && !i.documents ? <span className="font-medium text-destructive">{t("missingDocument")}</span> : null}
              {i.narration ? <span className="break-words">{i.narration}</span> : null}
            </div>
            {i.own ? <p className="text-sm text-muted-foreground">{te("cannotApproveOwn")}</p> : (
              <div className="flex flex-wrap gap-2">
                <Button className="h-11" disabled={pending || busy === i.id || (i.requireDocument && !i.documents)}
                  onClick={async () => { setBusy(i.id); const r = await run(() => approveEntryAction({ id: i.id }), { success: te("approved") }); setBusy(null); if (r.ok) router.refresh(); }}>
                  <Check className="size-4" aria-hidden />{te("approve")}
                </Button>
                <ReasonDialog title={t("rejectTitle")} description={t("rejectBody")} confirmLabel={t("reject")} destructive
                  trigger={<Button variant="outline" className="h-11" disabled={pending}><X className="size-4" aria-hidden />{t("reject")}</Button>}
                  onConfirm={(reason) => run(() => returnEntryAction({ id: i.id, reason }), { success: t("rejected") }).then((r) => { if (r.ok) router.refresh(); return r; })} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

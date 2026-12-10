"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Pencil, RotateCcw, Send, Trash2, Undo2, X } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import {
  approveEntryAction, cancelEntryAction, deleteDraftAction, postEntryAction, returnEntryAction, reverseEntryAction, submitEntryAction,
} from "@/features/accounting/actions";
import { useRunAction } from "@/components/app/use-run-action";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { ReasonDialog } from "@/components/app/reason-dialog";
import { Button } from "@/components/ui/button";

type Entry = { id: string; status: string; createdById: string; submittedById: string | null; editable: boolean; needsApproval: boolean; canFinish: boolean };
type Perms = { create: boolean; approve: boolean; post: boolean; reverse: boolean };

/** The next steps an entry allows, shown only when the user may take them (the server checks again). */
export function EntryActions({ entry, perms, userId, today }: { entry: Entry; perms: Perms; userId: string; today: string }) {
  const t = useTranslations("entries");
  const router = useRouter();
  const { run, pending } = useRunAction();
  const [busy, setBusy] = useState(false);
  const go = async (call: () => Promise<{ ok: boolean }>, success: string, after?: () => void) => {
    setBusy(true);
    const r = await run(call as never, { success });
    setBusy(false);
    if ((r as { ok: boolean }).ok) (after ?? (() => router.refresh()))();
  };
  const disabled = pending || busy;
  const own = entry.createdById === userId || entry.submittedById === userId;
  const s = entry.status;
  const buttons: React.ReactNode[] = [];

  if (s === "DRAFT" && perms.create && entry.editable) {
    buttons.push(<Button key="edit" asChild variant="outline"><Link href={`/entries/${entry.id}/edit`}><Pencil className="size-4" aria-hidden />{t("edit")}</Link></Button>);
  }
  if (s === "DRAFT" && entry.canFinish && entry.needsApproval && perms.create) {
    buttons.push(<Button key="submit" disabled={disabled} onClick={() => go(() => submitEntryAction({ id: entry.id }), t("sentForApproval"))}><Send className="size-4" aria-hidden />{t("sendForApproval")}</Button>);
  }
  if ((s === "DRAFT" && entry.canFinish && !entry.needsApproval && perms.post) || (s === "APPROVED" && entry.canFinish && perms.post)) {
    buttons.push(
      <ConfirmDialog key="post" title={t("recordTitle")} description={t("recordBody")} confirmLabel={t("record")}
        trigger={<Button disabled={disabled}><Check className="size-4" aria-hidden />{t("record")}</Button>}
        onConfirm={() => go(() => postEntryAction({ id: entry.id }), t("recorded"))} />,
    );
  }
  if (s === "PENDING_APPROVAL" && perms.approve) {
    buttons.push(own
      ? <p key="own" className="text-sm text-muted-foreground">{t("cannotApproveOwn")}</p>
      : <Button key="approve" disabled={disabled} onClick={() => go(() => approveEntryAction({ id: entry.id }), t("approved"))}><Check className="size-4" aria-hidden />{t("approve")}</Button>);
  }
  if ((s === "PENDING_APPROVAL" || s === "APPROVED") && perms.approve) {
    buttons.push(
      <ReasonDialog key="return" title={t("returnTitle")} description={t("returnBody")} confirmLabel={t("returnToDraft")}
        trigger={<Button variant="outline" disabled={disabled}><RotateCcw className="size-4" aria-hidden />{t("returnToDraft")}</Button>}
        onConfirm={(reason) => run(() => returnEntryAction({ id: entry.id, reason }), { success: t("returned") }).then((r) => { if (r.ok) router.refresh(); return r; })} />,
    );
  }
  if ((s === "PENDING_APPROVAL" || s === "APPROVED") && perms.create) {
    buttons.push(
      <ReasonDialog key="cancel" title={t("cancelTitle")} description={t("cancelBody")} confirmLabel={t("cancelEntry")} destructive
        trigger={<Button variant="outline" disabled={disabled}><X className="size-4" aria-hidden />{t("cancelEntry")}</Button>}
        onConfirm={(reason) => run(() => cancelEntryAction({ id: entry.id, reason }), { success: t("cancelled") }).then((r) => { if (r.ok) router.refresh(); return r; })} />,
    );
  }
  if (s === "DRAFT" && perms.create) {
    buttons.push(
      <ConfirmDialog key="delete" title={t("deleteTitle")} description={t("deleteBody")} confirmLabel={t("deleteDraft")} destructive
        trigger={<Button variant="ghost" className="text-destructive" disabled={disabled}><Trash2 className="size-4" aria-hidden />{t("deleteDraft")}</Button>}
        onConfirm={() => go(() => deleteDraftAction({ id: entry.id }), t("draftDeleted"), () => router.push("/entries"))} />,
    );
  }
  if (s === "POSTED" && perms.reverse) {
    buttons.push(
      <ReasonDialog key="reverse" title={t("reverseTitle")} description={t("reverseBody")} confirmLabel={t("reverse")} destructive
        date={{ label: t("reverseDate"), defaultValue: today }}
        trigger={<Button variant="outline" disabled={disabled}><Undo2 className="size-4" aria-hidden />{t("reverse")}</Button>}
        onConfirm={(reason, reversalDate) => run(() => reverseEntryAction({ id: entry.id, reason, reversalDate: reversalDate! }), { success: t("reversed") }).then((r) => { if (r.ok) router.refresh(); return r; })} />,
    );
  }
  return buttons.length ? <div className="flex flex-wrap gap-2 border-t pt-4">{buttons}</div> : null;
}

"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Calculator, TriangleAlert } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { submitDayCloseAction } from "@/features/cash/actions";
import { useRunAction } from "@/components/app/use-run-action";
import { Amount } from "@/components/app/amount";
import { DocumentPicker } from "@/components/app/document-picker";
import { TextField } from "@/components/app/form-bits";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { money } from "@/lib/money";
import { formatBusinessDate } from "@/lib/dates";

const AMOUNT = /^\d{1,16}(\.\d{1,2})?$/u;

/**
 * Day-end cash count of one cash account. The expected cash comes from the server (recorded entries only); the
 * server checks it again and refuses the count if entries changed meanwhile. A difference is only recorded (N9).
 */
export function DayCloseDialog({ accountId, accountName, date, expected, fingerprint }: {
  accountId: string; accountName: string; date: string; expected: string; fingerprint: string;
}) {
  const t = useTranslations("rojmel");
  const tc = useTranslations("common");
  const router = useRouter();
  const id = useId();
  const { run, pending } = useRunAction();
  const [open, setOpen] = useState(false);
  const [counted, setCounted] = useState("");
  const [explanation, setExplanation] = useState("");
  const [notes, setNotes] = useState("");
  const [files, setFiles] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const valid = AMOUNT.test(counted.trim());
  // Comparison only (no figure is worked out here): the server records the difference.
  const differs = valid && !money(counted.trim()).equals(money(expected));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!valid) next.counted = "ledger_amount_format";
    if (differs && explanation.trim().length < 3) next.explanation = "cash_close_explain";
    setErrors(next);
    if (Object.keys(next).length) return;
    const r = await run(() => submitDayCloseAction({ accountId, date, counted: counted.trim(), explanation, notes, fingerprint, attachmentIds: files }), { success: t("countSaved") });
    if (r.ok) {
      setOpen(false);
      router.refresh();
    } else if (r.error.fieldErrors) {
      setErrors(Object.fromEntries(Object.entries(r.error.fieldErrors).map(([k, v]) => [k, v[0] ?? "VALIDATION"])));
    } else if (r.error.messageKey === "cash_close_stale") {
      // The expected cash changed: show the new figure before counting again.
      setOpen(false);
      router.refresh();
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); setErrors({}); }}>
      <DialogTrigger asChild>
        <Button variant="outline" className="h-11"><Calculator className="size-4" aria-hidden />{t("countCash")}</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <form onSubmit={submit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{t("countTitle", { account: accountName })}</DialogTitle>
            <DialogDescription>{t("countIntro", { date: formatBusinessDate(date) })}</DialogDescription>
          </DialogHeader>
          <div className="flex items-center justify-between rounded-lg border bg-muted/40 p-3">
            <span className="text-sm text-muted-foreground">{t("expectedCash")}</span>
            <Amount value={expected} className="text-lg font-semibold" />
          </div>
          <TextField id={`${id}-counted`} label={t("countedCash")} error={errors.counted} hint={t("countedHint")}>
            <Input id={`${id}-counted`} inputMode="decimal" autoComplete="off" className="h-11 text-lg" value={counted} aria-invalid={!!errors.counted}
              onChange={(e) => setCounted(e.target.value)} autoFocus />
          </TextField>
          {differs ? (
            <p role="status" className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/15 p-3 text-sm">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{t("differsWarning")}
            </p>
          ) : null}
          <TextField id={`${id}-why`} label={t("explanation")} optional={!differs} error={errors.explanation}>
            <Textarea id={`${id}-why`} rows={2} maxLength={500} value={explanation} aria-invalid={!!errors.explanation} onChange={(e) => setExplanation(e.target.value)} />
          </TextField>
          <TextField id={`${id}-notes`} label={t("notes")} optional>
            <Textarea id={`${id}-notes`} rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </TextField>
          <div className="grid gap-1.5">
            <span className="text-sm font-medium">{t("countPhotos")}</span>
            <DocumentPicker compact purpose="cash-count-document" disabled={pending}
              onUploaded={(fileId) => { setFiles((xs) => [...xs, fileId]); return true; }}
              onRemove={(fileId) => setFiles((xs) => xs.filter((x) => x !== fileId))} />
          </div>
          <p className="text-xs text-muted-foreground">{t("countNoAdjust")}</p>
          <DialogFooter>
            <Button type="button" variant="outline" className="h-11" onClick={() => setOpen(false)}>{tc("cancel")}</Button>
            <Button type="submit" className="h-11" disabled={pending}>{pending ? tc("saving") : t("saveCount")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

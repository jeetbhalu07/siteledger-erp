"use client";

import { useId, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useMessage } from "./use-message";

type Result = { ok: boolean; error?: { fieldErrors?: Record<string, string[]>; messageKey?: string } };

/**
 * Confirmation that needs a written reason (and optionally a date), e.g. undoing a recorded entry or reopening a
 * locked month. The reason is stored in the audit history. The server validates it again (min. 3 characters).
 */
export function ReasonDialog({
  trigger, title, description, confirmLabel, destructive, date, onConfirm,
}: {
  trigger: ReactNode; title: string; description: string; confirmLabel: string; destructive?: boolean;
  date?: { label: string; defaultValue: string };
  onConfirm: (reason: string, date?: string) => Promise<Result>;
}) {
  const t = useTranslations("common");
  const msg = useMessage();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [day, setDay] = useState(date?.defaultValue ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 3) {
      setError("ledger_reason_required");
      return;
    }
    setPending(true);
    const r = await onConfirm(reason.trim(), date ? day : undefined);
    setPending(false);
    if (r.ok) {
      setOpen(false);
      setReason("");
    } else if (r.error?.fieldErrors?.reason) setError(r.error.fieldErrors.reason[0] ?? null);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); setError(null); }}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <Field data-invalid={!!error}>
            <FieldLabel htmlFor={`${id}-reason`}>{t("reason")}</FieldLabel>
            <Textarea id={`${id}-reason`} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={!!error} maxLength={500} autoFocus />
            {error ? <FieldError>{msg(error)}</FieldError> : null}
          </Field>
          {date ? (
            <Field>
              <FieldLabel htmlFor={`${id}-date`}>{date.label}</FieldLabel>
              <Input id={`${id}-date`} type="date" value={day} onChange={(e) => setDay(e.target.value)} />
            </Field>
          ) : null}
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline">{t("cancel")}</Button></DialogClose>
            <Button type="submit" variant={destructive ? "destructive" : "default"} disabled={pending}>{pending ? t("saving") : confirmLabel}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

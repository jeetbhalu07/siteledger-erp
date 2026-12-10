"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { Plus, Upload } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "@/i18n/navigation";
import { registerSourceAction } from "@/features/business/actions";
import { sourceSchema } from "@/features/business/schemas";
import { MAX_IMPORT_BYTES } from "@/modules/imports/limits";
import { useRunAction } from "@/components/app/use-run-action";
import { useMessage } from "@/components/app/use-message";
import { NativeSelect, TextField, applyFieldErrors } from "@/components/app/form-bits";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

const SOURCE_KINDS = sourceSchema.shape.kind.options;

export function AddSourceDialog() {
  const t = useTranslations("imports");
  const tb = useTranslations("business");
  const tc = useTranslations("common");
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const { run, pending } = useRunAction();
  const form = useForm<z.input<typeof sourceSchema>, unknown, z.output<typeof sourceSchema>>({
    resolver: zodResolver(sourceSchema), defaultValues: { kind: "EXCEL", name: "", description: "", coversFrom: "", coversTo: "", custodian: "" },
  });
  const e = form.formState.errors;
  const onSubmit = form.handleSubmit(async (values) => {
    const r = await run(() => registerSourceAction(values), { success: tb("sourceAdded") });
    if (r.ok) { form.reset(); setOpen(false); router.refresh(); } else applyFieldErrors(r, form.setError);
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline"><Plus className="size-4" aria-hidden />{t("addSource")}</Button></DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <DialogHeader><DialogTitle>{t("addSource")}</DialogTitle><DialogDescription>{t("addSourceIntro")}</DialogDescription></DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField id={`${id}-kind`} label={tb("sourceKind")}>
              <NativeSelect id={`${id}-kind`} className="h-9" {...form.register("kind")}>
                {SOURCE_KINDS.map((k) => <option key={k} value={k}>{tb(`source_${k}`)}</option>)}
              </NativeSelect>
            </TextField>
            <TextField id={`${id}-name`} label={tb("sourceName")} error={e.name?.message}><Input id={`${id}-name`} aria-invalid={!!e.name} {...form.register("name")} /></TextField>
            <TextField id={`${id}-from`} label={tb("sourceFrom")} optional><Input id={`${id}-from`} type="date" {...form.register("coversFrom")} /></TextField>
            <TextField id={`${id}-to`} label={tb("sourceTo")} optional><Input id={`${id}-to`} type="date" {...form.register("coversTo")} /></TextField>
            <TextField id={`${id}-cust`} label={tb("sourceCustodian")} optional><Input id={`${id}-cust`} {...form.register("custodian")} /></TextField>
          </div>
          <TextField id={`${id}-desc`} label={tb("sourceDescription")} optional><Textarea id={`${id}-desc`} rows={2} {...form.register("description")} /></TextField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>{tc("cancel")}</Button>
            <Button type="submit" disabled={pending}>{pending ? tc("saving") : tc("save")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Upload: the file is checked by its content on the server; formulas and macros are never run. */
export function UploadForm({ sources }: { sources: { id: string; label: string }[] }) {
  const t = useTranslations("imports");
  const msg = useMessage();
  const router = useRouter();
  const id = useId();
  const [kind, setKind] = useState<"OPENING_BALANCES" | "HISTORICAL_TRANSACTIONS">("OPENING_BALANCES");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    setError(null);
    const fd = new FormData(ev.currentTarget);
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) return setError("import_file_empty");
    if (file.size > MAX_IMPORT_BYTES) return setError("import_file_too_large");
    if (!/\.(csv|xlsx)$/iu.test(file.name)) return setError("import_file_type");
    if (kind === "OPENING_BALANCES" && !fd.get("asOfDate")) return setError("import_as_of_required");
    setPending(true);
    try {
      const res = await fetch("/api/imports/upload", { method: "POST", body: fd });
      const body = (await res.json().catch(() => null)) as { ok: boolean; data?: { id: string }; error?: { messageKey: string } } | null;
      if (body?.ok && body.data) {
        toast.success(t("uploaded"));
        router.push(`/imports/${body.data.id}`);
      } else setError(body?.error?.messageKey ?? "INTERNAL");
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-3" encType="multipart/form-data">
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField id={`${id}-src`} label={t("source")}>
          <NativeSelect id={`${id}-src`} name="sourceId" className="h-9" required>
            {sources.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </NativeSelect>
        </TextField>
        <TextField id={`${id}-kind`} label={t("whatIsInIt")}>
          <NativeSelect id={`${id}-kind`} name="kind" className="h-9" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option value="OPENING_BALANCES">{t("kind_OPENING_BALANCES")}</option>
            <option value="HISTORICAL_TRANSACTIONS">{t("kind_HISTORICAL_TRANSACTIONS")}</option>
          </NativeSelect>
        </TextField>
        {kind === "OPENING_BALANCES" ? (
          <TextField id={`${id}-asof`} label={t("asOfDate")} hint={t("asOfHint")}><Input id={`${id}-asof`} name="asOfDate" type="date" /></TextField>
        ) : null}
        <TextField id={`${id}-file`} label={t("file")}>
          <Input id={`${id}-file`} name="file" type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" />
        </TextField>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{msg(error)}</p> : null}
      <div><Button type="submit" disabled={pending}><Upload className="size-4" aria-hidden />{pending ? t("uploading") : t("upload")}</Button></div>
    </form>
  );
}

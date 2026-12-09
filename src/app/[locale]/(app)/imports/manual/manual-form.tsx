"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { stageManualAction } from "@/features/accounting/actions";
import { MANUAL_EXTRACTIONS } from "@/features/accounting/schemas";
import { useRunAction } from "@/components/app/use-run-action";
import { useMessage } from "@/components/app/use-message";
import { NativeSelect, TextField } from "@/components/app/form-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Kind = "OPENING_BALANCES" | "HISTORICAL_TRANSACTIONS";
type Row = Record<string, string>;

/**
 * Typing rows from paper books, WhatsApp messages or receipts. Every row keeps where it came from (page, message
 * date, receipt number). Nothing is filled in automatically; empty required cells become row errors to fix.
 * AI-extracted rows must be reviewed by a person before anyone can approve them.
 */
export function ManualForm({ sources, fields }: { sources: { id: string; label: string }[]; fields: Record<Kind, { key: string; required: boolean }[]> }) {
  const t = useTranslations("imports");
  const msg = useMessage();
  const router = useRouter();
  const id = useId();
  const { run, pending } = useRunAction();
  const [sourceId, setSourceId] = useState(sources[0]?.id ?? "");
  const [kind, setKind] = useState<Kind>("OPENING_BALANCES");
  const [extraction, setExtraction] = useState<(typeof MANUAL_EXTRACTIONS)[number]>("HUMAN_TRANSCRIPTION");
  const [label, setLabel] = useState("");
  const [asOf, setAsOf] = useState("");
  const blank = (): Row => ({ source_ref: "" });
  const [rows, setRows] = useState<Row[]>([blank(), blank()]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const cols = fields[kind];

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const filled = rows.filter((r) => Object.values(r).some((v) => v.trim()));
    const r = await run(() => stageManualAction({ sourceId, kind, extraction, label, asOfDate: kind === "OPENING_BALANCES" ? asOf : null, rows: filled }));
    if (r.ok) router.push(`/imports/${r.data.id}`);
    else setErrors(Object.fromEntries(Object.entries(r.error.fieldErrors ?? {}).map(([k, v]) => [k, v[0] ?? ""])));
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-5">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <TextField id={`${id}-src`} label={t("source")} error={errors.sourceId}>
          <NativeSelect id={`${id}-src`} className="h-9" value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
            {sources.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </NativeSelect>
        </TextField>
        <TextField id={`${id}-kind`} label={t("whatIsInIt")}>
          <NativeSelect id={`${id}-kind`} className="h-9" value={kind} onChange={(e) => { setKind(e.target.value as Kind); setRows([blank(), blank()]); }}>
            <option value="OPENING_BALANCES">{t("kind_OPENING_BALANCES")}</option>
            <option value="HISTORICAL_TRANSACTIONS">{t("kind_HISTORICAL_TRANSACTIONS")}</option>
          </NativeSelect>
        </TextField>
        <TextField id={`${id}-how`} label={t("howTyped")}>
          <NativeSelect id={`${id}-how`} className="h-9" value={extraction} onChange={(e) => setExtraction(e.target.value as typeof extraction)}>
            {MANUAL_EXTRACTIONS.map((x) => <option key={x} value={x}>{t(`extraction_${x}`)}</option>)}
          </NativeSelect>
        </TextField>
        <TextField id={`${id}-label`} label={t("batchName")} error={errors.label}>
          <Input id={`${id}-label`} value={label} onChange={(e) => setLabel(e.target.value)} placeholder={t("batchNameHint")} aria-invalid={!!errors.label} />
        </TextField>
        {kind === "OPENING_BALANCES" ? (
          <TextField id={`${id}-asof`} label={t("asOfDate")} error={errors.asOfDate}><Input id={`${id}-asof`} type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} /></TextField>
        ) : null}
      </div>
      {extraction === "AI_EXTRACTED" ? <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">{t("aiNote")}</p> : null}
      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">{t("rows")}</legend>
        <div className="overflow-x-auto rounded-lg border" role="region" aria-label={t("rows")} tabIndex={0}>
          <table className="w-full min-w-[48rem] text-sm">
            <thead>
              <tr className="border-b bg-muted/40">
                <th className="px-2 py-2 text-left font-medium">#</th>
                {cols.map((c) => <th key={c.key} className="px-2 py-2 text-left font-medium">{t(`field_${c.key}` as never)}{c.required ? " *" : ""}</th>)}
                <th className="px-2 py-2 text-left font-medium">{t("field_source_ref")}</th>
                <th className="px-2 py-2"><span className="sr-only">{t("removeRow")}</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i} className="border-b last:border-0">
                  <td className="px-2 py-1.5 tabular-nums text-muted-foreground">{i + 1}</td>
                  {[...cols.map((c) => c.key), "source_ref"].map((k) => (
                    <td key={k} className="px-1 py-1.5">
                      <Input
                        aria-label={`${t(`field_${k}` as never)} ${i + 1}`} value={row[k] ?? ""} type={k === "date" ? "date" : "text"}
                        inputMode={k === "debit" || k === "credit" ? "decimal" : undefined} className="h-8 min-w-24"
                        onChange={(e) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: e.target.value } : r)))}
                      />
                    </td>
                  ))}
                  <td className="px-1 py-1.5">
                    <Button type="button" variant="ghost" size="icon" disabled={rows.length <= 1} onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))} aria-label={t("removeRowN", { n: i + 1 })}>
                      <Trash2 className="size-4" aria-hidden />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div><Button type="button" variant="outline" size="sm" onClick={() => setRows((rs) => [...rs, blank()])} disabled={rows.length >= 500}><Plus className="size-4" aria-hidden />{t("addRow")}</Button></div>
        {errors.rows ? <p role="alert" className="text-sm text-destructive">{msg(errors.rows)}</p> : null}
      </fieldset>
      <p className="text-sm text-muted-foreground">{t("manualCheckNote")}</p>
      <div><Button type="submit" disabled={pending || !sourceId}>{pending ? t("checking") : t("stageRows")}</Button></div>
    </form>
  );
}

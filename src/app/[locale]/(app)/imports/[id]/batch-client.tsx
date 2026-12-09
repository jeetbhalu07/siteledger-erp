"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import {
  approveImportAction, archiveImportAction, cancelImportAction, commitImportAction, remapImportAction, reviewImportAction,
} from "@/features/accounting/actions";
import { useRunAction } from "@/components/app/use-run-action";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { ReasonDialog } from "@/components/app/reason-dialog";
import { NativeSelect } from "@/components/app/form-bits";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";

type Batch = {
  id: string; kind: "OPENING_BALANCES" | "HISTORICAL_TRANSACTIONS"; status: string; extraction: string;
  reviewed: boolean; reviewedByMe: boolean; possibleDuplicates: number; ready: boolean;
};

/**
 * The review steps for one batch: check (for typed or AI-read rows), approve, and — only for opening balances, only
 * after the migration plan (gate G6) names this date — record. Every server step re-checks all of this.
 */
export function BatchActions({ batch, perms, gate }: {
  batch: Batch;
  perms: { run: boolean; approve: boolean; post: boolean };
  gate: { activated: boolean; migration: { strategy: string; cutoverDate: string } | null; asOf: string | null };
}) {
  const t = useTranslations("imports");
  const router = useRouter();
  const id = useId();
  const { run, pending } = useRunAction();
  const [ack, setAck] = useState(false);
  const after = (r: { ok: boolean }) => { if (r.ok) router.refresh(); return r; };
  const live = ["STAGED", "VALIDATED", "APPROVED"].includes(batch.status);
  const needsReview = batch.extraction === "AI_EXTRACTED" || batch.extraction === "HUMAN_TRANSCRIPTION";
  const aiSamePerson = batch.extraction === "AI_EXTRACTED" && batch.reviewedByMe;

  // Why recording is not possible yet (shown as plain text; the server is the real check).
  const commitBlock =
    batch.kind !== "OPENING_BALANCES" ? "import_history_commit_disabled"
    : !gate.migration ? "import_gate_closed"
    : gate.migration.strategy === "FULL_HISTORY" ? "import_strategy_mismatch"
    : gate.asOf !== gate.migration.cutoverDate ? "import_as_of_not_cutover"
    : !gate.activated ? "import_not_active"
    : null;

  if (!live) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("stepsTitle")}</CardTitle>
        <CardDescription>{t("stepsIntro")}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {batch.status === "VALIDATED" ? (
          <>
            {!batch.ready ? <p className="text-sm text-destructive">{t("fixFirst")}</p> : null}
            <div className="flex flex-wrap items-center gap-2">
              {needsReview && perms.run ? (
                batch.reviewed ? <span className="text-sm text-muted-foreground">{t("reviewDone")}</span> : (
                  <ConfirmDialog
                    title={t("reviewTitle")} description={t("reviewBody")} confirmLabel={t("markReviewed")}
                    trigger={<Button variant="outline" disabled={pending}>{t("markReviewed")}</Button>}
                    onConfirm={async () => { after(await run(() => reviewImportAction({ id: batch.id }), { success: t("reviewed") })); }}
                  />
                )
              ) : null}
              {perms.approve ? (
                <ConfirmDialog
                  title={t("approveTitle")} description={t("approveBody")} confirmLabel={t("approve")}
                  trigger={<Button disabled={pending || !batch.ready || (needsReview && !batch.reviewed) || aiSamePerson || (batch.possibleDuplicates > 0 && !ack)}>{t("approve")}</Button>}
                  onConfirm={async () => { after(await run(() => approveImportAction({ id: batch.id, acknowledgePossibleDuplicates: ack }), { success: t("approved") })); }}
                />
              ) : <span className="text-sm text-muted-foreground">{t("approveNoPermission")}</span>}
            </div>
            {needsReview && !batch.reviewed ? <p className="text-sm text-muted-foreground">{t("reviewFirst")}</p> : null}
            {aiSamePerson ? <p className="text-sm text-muted-foreground">{t("aiSamePerson")}</p> : null}
            {batch.possibleDuplicates > 0 && perms.approve ? (
              <div className="flex items-start gap-2">
                <Checkbox id={`${id}-ack`} checked={ack} onCheckedChange={(v) => setAck(v === true)} />
                <label htmlFor={`${id}-ack`} className="text-sm">{t("ackDuplicates", { count: batch.possibleDuplicates })}</label>
              </div>
            ) : null}
          </>
        ) : null}

        {batch.status === "APPROVED" ? (
          <div className="grid gap-2">
            <p className="text-sm">{t("approvedNote")}</p>
            {commitBlock ? <p className="text-sm text-muted-foreground">{t(`commitBlock_${commitBlock}` as never)}</p> : perms.approve && perms.post ? (
              <div>
                <ConfirmDialog
                  title={t("commitTitle")} description={t("commitBody")} confirmLabel={t("commit")}
                  trigger={<Button disabled={pending}>{t("commit")}</Button>}
                  onConfirm={async () => { after(await run(() => commitImportAction({ id: batch.id }), { success: t("committed") })); }}
                />
              </div>
            ) : <p className="text-sm text-muted-foreground">{t("commitNoPermission")}</p>}
          </div>
        ) : null}

        {perms.run ? (
          <div className="flex flex-wrap gap-2 border-t pt-3">
            <ConfirmDialog
              title={t("cancelTitle")} description={t("cancelBody")} confirmLabel={t("cancelBatch")} destructive
              trigger={<Button variant="ghost" size="sm" disabled={pending}>{t("cancelBatch")}</Button>}
              onConfirm={async () => { after(await run(() => cancelImportAction({ id: batch.id }), { success: t("cancelled") })); }}
            />
            <ReasonDialog
              title={t("archiveTitle")} description={t("archiveBody")} confirmLabel={t("archive")}
              trigger={<Button variant="ghost" size="sm" disabled={pending}>{t("archive")}</Button>}
              onConfirm={(reason) => run(() => archiveImportAction({ id: batch.id, reason }), { success: t("archived") }).then(after)}
            />
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

/** Which file column holds which field. Saving re-checks every row. */
export function MappingEditor({ id, header, fields, mapping }: {
  id: string; header: string[]; fields: { key: string; required: boolean }[]; mapping: Record<string, number | null>;
}) {
  const t = useTranslations("imports");
  const router = useRouter();
  const uid = useId();
  const { run, pending } = useRunAction();
  const [m, setM] = useState<Record<string, number | null>>(() => Object.fromEntries(fields.map((f) => [f.key, mapping[f.key] ?? null])));
  const missing = fields.some((f) => f.required && m[f.key] == null);
  const save = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const r = await run(() => remapImportAction({ id, mapping: m }), { success: t("mappingSaved") });
    if (r.ok) router.refresh();
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("mappingTitle")}</CardTitle>
        <CardDescription>{t("mappingIntro")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={save} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {fields.map((f) => (
              <div key={f.key} className="grid gap-1.5">
                <label htmlFor={`${uid}-${f.key}`} className="text-sm font-medium">{t(`field_${f.key}` as never)}{f.required ? " *" : ""}</label>
                <NativeSelect
                  id={`${uid}-${f.key}`} className="h-9" value={m[f.key] == null ? "" : String(m[f.key])}
                  onChange={(e) => setM((x) => ({ ...x, [f.key]: e.target.value === "" ? null : Number.parseInt(e.target.value, 10) }))}
                >
                  <option value="">{t("notInFile")}</option>
                  {header.map((h, i) => <option key={i} value={i}>{h || t("columnN", { n: i + 1 })}</option>)}
                </NativeSelect>
              </div>
            ))}
          </div>
          {missing ? <p className="text-sm text-destructive">{t("mappingMissing")}</p> : null}
          <div><Button type="submit" variant="outline" disabled={pending || missing}>{t("saveMapping")}</Button></div>
        </form>
      </CardContent>
    </Card>
  );
}

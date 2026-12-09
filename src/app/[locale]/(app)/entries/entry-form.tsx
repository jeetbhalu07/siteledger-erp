"use client";

import { useId, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Controller, useFieldArray, useForm, useWatch, type Control } from "react-hook-form";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "@/i18n/navigation";
import { saveEntryAction, updateEntryAction } from "@/features/accounting/actions";
import type { EntryFormData } from "@/features/accounting/queries";
import { lineTotals } from "@/modules/ledger/validation";
import { formatINR } from "@/lib/money";
import { useRunAction } from "@/components/app/use-run-action";
import { useMessage } from "@/components/app/use-message";
import { AccountPicker, NativeSelect, TextField, applyFieldErrors, useAccountName } from "@/components/app/form-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

/**
 * Quick entry (doc 10: 10–15 s for a common entry). The user states what happened in plain words; the server turns
 * the intent into balanced lines (voucher service → ledger engine). The form never decides accounting policy:
 * it only lists the accounts each kind of entry may use, and the server re-checks everything.
 */

type Values = Record<string, unknown> & { voucherDate: string; amount?: string; narration?: string; referenceNo?: string; counterparty?: string; siteId?: string; lines?: JournalLine[] };
type JournalLine = { accountId: string; debit: string; credit: string; narration: string };
type Picker = { name: string; label: string; list: "money" | "others" | "expense" };

const cleanAmount = (v: unknown) => String(v ?? "").replace(/[,\s₹]/gu, "");

export function EntryForm({ data, intent, advanced, edit }: {
  data: EntryFormData; intent: string; advanced: boolean;
  edit?: { id: string; version: number; payload: Record<string, unknown> };
}) {
  const t = useTranslations("entries");
  const ta = useTranslations("accounts");
  const tc = useTranslations("common");
  const msg = useMessage();
  const router = useRouter();
  const name = useAccountName();
  const uid = useId();
  const { run, pending } = useRunAction();
  const [clientKey, setClientKey] = useState(() => crypto.randomUUID());
  const amountRef = useRef<HTMLInputElement | null>(null);
  const isJournal = intent === "MANUAL_JOURNAL";
  const isOwner = intent.startsWith("OWNER_");

  const pickers: Picker[] = ({
    MONEY_IN: [{ name: "moneyAccountId", label: t("receivedIn"), list: "money" }, { name: "otherAccountId", label: t("receivedFor"), list: "others" }],
    MONEY_OUT: [{ name: "moneyAccountId", label: t("paidFrom"), list: "money" }, { name: "otherAccountId", label: t("paidFor"), list: "others" }],
    TRANSFER: [{ name: "fromAccountId", label: t("transferFrom"), list: "money" }, { name: "toAccountId", label: t("transferTo"), list: "money" }],
    OWNER_CAPITAL_IN: [{ name: "moneyAccountId", label: t("receivedIn"), list: "money" }],
    OWNER_DRAWINGS: [{ name: "moneyAccountId", label: t("paidFrom"), list: "money" }],
    OWNER_REIMBURSE: [{ name: "moneyAccountId", label: t("paidFrom"), list: "money" }],
    OWNER_PAID_EXPENSE: [{ name: "expenseAccountId", label: t("paidFor"), list: "expense" }],
  } as Record<string, Picker[]>)[intent] ?? [];
  const lists = {
    money: data.money,
    others: data.others,
    expense: data.all.filter((a) => (a.accountClass === "EXPENSE" || a.accountClass === "ASSET") && a.groupKey !== "cash" && a.groupKey !== "bank"),
  };
  const withSite = data.sites.length > 0 && ["MONEY_IN", "MONEY_OUT", "OWNER_PAID_EXPENSE"].includes(intent);
  const withCounterparty = intent === "MONEY_IN" || intent === "MONEY_OUT";

  const defaults = useMemo<Values>(() => {
    if (edit) {
      const p = edit.payload;
      return { ...p, siteId: (p.siteId as string | null) ?? "", lines: (p.lines as JournalLine[] | undefined)?.map((l) => ({ ...l, debit: l.debit === "0.00" ? "" : l.debit, credit: l.credit === "0.00" ? "" : l.credit, narration: l.narration ?? "" })) } as Values;
    }
    const money = data.lastMoney && data.money.some((m) => m.id === data.lastMoney) ? data.lastMoney : data.money.length === 1 ? data.money[0]!.id : "";
    const v: Values = { voucherDate: data.today, amount: "", narration: "", referenceNo: "", counterparty: "", siteId: data.sites.length === 1 ? data.sites[0]!.id : "" };
    for (const p of pickers) v[p.name] = p.list === "money" && p.name !== "toAccountId" ? money : "";
    if (isOwner) v.ownerId = data.owners.length === 1 ? data.owners[0]!.id : "";
    if (isJournal) v.lines = [{ accountId: "", debit: "", credit: "", narration: "" }, { accountId: "", debit: "", credit: "", narration: "" }];
    return v;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intent, edit]);

  const form = useForm<Values>({ defaultValues: defaults });
  const e = form.formState.errors as Record<string, { message?: string } | undefined>;
  const watched = useWatch({ control: form.control }) as Values;

  const payload = (v: Values): Record<string, unknown> => {
    if (isJournal) {
      return {
        voucherDate: v.voucherDate, narration: v.narration ?? "", referenceNo: v.referenceNo ?? "",
        lines: (v.lines ?? []).filter((l) => l.accountId || l.debit || l.credit).map((l) => ({
          accountId: l.accountId, debit: cleanAmount(l.debit) || "0", credit: cleanAmount(l.credit) || "0", narration: l.narration || null,
        })),
      };
    }
    const out: Record<string, unknown> = { ...v, amount: cleanAmount(v.amount), siteId: withSite && v.siteId ? v.siteId : null };
    delete out.lines;
    if (!withCounterparty) delete out.counterparty;
    return out;
  };

  const submit = (finish: boolean) => form.handleSubmit(async (v) => {
    const body = payload(v);
    const r = edit
      ? await run(() => updateEntryAction({ id: edit.id, version: edit.version, payload: body, finish }))
      : await run(() => saveEntryAction({ intent: intent as never, payload: body, clientKey, finish }));
    if (!r.ok) {
      applyFieldErrors(r, form.setError);
      return;
    }
    toast.success(r.data.status === "POSTED" ? t("recorded") : r.data.status === "PENDING_APPROVAL" ? t("sentForApproval") : t("draftSaved"));
    if (edit) {
      router.push(`/entries/${edit.id}`);
      return;
    }
    // Ready for the next entry: keep the date and money account, clear the rest, new submit key.
    setClientKey(crypto.randomUUID());
    form.reset({ ...defaults, voucherDate: v.voucherDate, ...Object.fromEntries(pickers.filter((p) => p.list === "money").map((p) => [p.name, v[p.name]])) });
    amountRef.current?.focus();
    router.refresh();
  });

  const finishLabel = data.needsApproval ? t("sendForApproval") : t("record");
  const summary = summaryText();

  function summaryText() {
    if (isJournal) return null;
    const amt = cleanAmount(watched.amount);
    if (!/^\d{1,16}(\.\d{1,2})?$/u.test(amt) || /^0+(\.0+)?$/u.test(amt)) return null;
    const acc = (id: unknown) => data.all.find((a) => a.id === id);
    const owner = data.owners.find((o) => o.id === watched.ownerId);
    const parts = pickers.map((p) => acc(watched[p.name]));
    if (parts.some((p) => !p) || (isOwner && !owner)) return null;
    return t(`summary_${intent}` as never, { amount: formatINR(amt), a: parts[0] ? name(parts[0]) : "", b: parts[1] ? name(parts[1]) : "", owner: owner ? name(owner) : "" } as never);
  }

  return (
    <form noValidate onSubmit={(ev) => void submit(data.canFinish)(ev)} className="grid gap-5" aria-describedby={`${uid}-what`}>
      <p id={`${uid}-what`} className="sr-only">{t(`intent_${intent}` as never)}</p>
      {!isJournal ? (
        <TextField id={`${uid}-amount`} label={t("amount")} error={e.amount?.message}>
          <div className="relative">
            <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-lg text-muted-foreground" aria-hidden>₹</span>
            <Input
              id={`${uid}-amount`} inputMode="decimal" autoComplete="off" autoFocus={!edit} placeholder="0.00" aria-invalid={!!e.amount}
              className="h-14 pl-8 text-2xl font-semibold tabular-nums"
              {...form.register("amount")}
              ref={(el) => { form.register("amount").ref(el); amountRef.current = el; }}
            />
          </div>
        </TextField>
      ) : null}

      {isOwner ? (
        <TextField id={`${uid}-owner`} label={t("owner")} error={e.ownerId?.message}>
          <Controller control={form.control} name="ownerId" render={({ field }) => (
            <NativeSelect id={`${uid}-owner`} className="h-10" value={String(field.value ?? "")} onChange={(ev) => field.onChange(ev.target.value)} aria-invalid={!!e.ownerId}>
              <option value="">{t("chooseOwner")}</option>
              {data.owners.map((o) => <option key={o.id} value={o.id}>{name(o)}</option>)}
            </NativeSelect>
          )} />
        </TextField>
      ) : null}

      {pickers.length ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {pickers.map((p) => (
            <TextField key={p.name} id={`${uid}-${p.name}`} label={p.label} error={e[p.name]?.message}>
              <Controller control={form.control} name={p.name} render={({ field }) => (
                <AccountPicker
                  id={`${uid}-${p.name}`} value={String(field.value ?? "")} onChange={field.onChange} accounts={lists[p.list]} invalid={!!e[p.name]}
                  placeholder={t("chooseAccount")} showCode={advanced} groupLabel={p.list === "money" ? undefined : (c) => ta(`class_${c}` as never)}
                />
              )} />
            </TextField>
          ))}
        </div>
      ) : null}

      {isJournal ? <JournalLines control={form.control} data={data} errors={e} uid={uid} /> : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <TextField id={`${uid}-date`} label={t("date")} error={e.voucherDate?.message}>
          <Input id={`${uid}-date`} type="date" aria-invalid={!!e.voucherDate} {...form.register("voucherDate")} />
        </TextField>
        {withCounterparty ? (
          <TextField id={`${uid}-party`} label={intent === "MONEY_IN" ? t("fromWhom") : t("toWhom")} optional error={e.counterparty?.message}>
            <Input id={`${uid}-party`} autoComplete="off" {...form.register("counterparty")} />
          </TextField>
        ) : null}
        {withSite ? (
          <TextField id={`${uid}-site`} label={t("site")} optional>
            <NativeSelect id={`${uid}-site`} className="h-10" {...form.register("siteId")}>
              <option value="">{t("noSite")}</option>
              {data.sites.map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}
            </NativeSelect>
          </TextField>
        ) : null}
        <TextField id={`${uid}-ref`} label={t("reference")} optional error={e.referenceNo?.message}>
          <Input id={`${uid}-ref`} autoComplete="off" {...form.register("referenceNo")} />
        </TextField>
      </div>
      <TextField id={`${uid}-note`} label={isJournal ? t("reason") : t("note")} optional={!isJournal} error={e.narration?.message}>
        <Textarea id={`${uid}-note`} rows={2} aria-invalid={!!e.narration} {...form.register("narration")} />
      </TextField>

      {summary ? <p className="rounded-lg bg-muted px-3 py-2 text-sm" aria-live="polite">{summary}</p> : null}
      {e._?.message ? <p role="alert" className="text-sm text-destructive">{msg(e._.message)}</p> : null}
      {!data.canFinish ? <p className="text-sm text-muted-foreground">{data.activated ? t("draftOnlyNoPermission") : t("draftOnlyNotActive")}</p> : null}

      <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] -mx-1 flex flex-col-reverse gap-2 bg-background/95 px-1 py-2 backdrop-blur sm:static sm:flex-row sm:bg-transparent sm:p-0">
        {data.canFinish ? (
          <>
            <Button type="button" variant="outline" disabled={pending} onClick={(ev) => void submit(false)(ev)}>{t("saveDraft")}</Button>
            <Button type="submit" size="lg" disabled={pending}>{pending ? tc("saving") : finishLabel}</Button>
          </>
        ) : (
          <Button type="submit" size="lg" disabled={pending}>{pending ? tc("saving") : t("saveDraft")}</Button>
        )}
      </div>
    </form>
  );
}

/** General entry lines (advanced view only): each line one account and one side; totals from lineTotals. */
function JournalLines({ control, data, errors, uid }: { control: Control<Values>; data: EntryFormData; errors: Record<string, { message?: string } | undefined>; uid: string }) {
  const ta = useTranslations("acct");
  const tac = useTranslations("accounts");
  const msg = useMessage();
  const { fields, append, remove } = useFieldArray({ control, name: "lines" as never });
  const lines = (useWatch({ control, name: "lines" as never }) ?? []) as unknown as JournalLine[];
  const valid = lines.map((l) => ({ debit: cleanAmount(l.debit) || "0", credit: cleanAmount(l.credit) || "0" })).filter((l) => /^\d{1,16}(\.\d{1,2})?$/u.test(l.debit) && /^\d{1,16}(\.\d{1,2})?$/u.test(l.credit));
  const totals = valid.length ? lineTotals(valid) : null;
  const lineErr = (i: number, k: string) => errors[`lines.${i}.${k}`]?.message;
  return (
    <fieldset className="grid gap-3">
      <legend className="mb-2 text-sm font-medium">{ta("lines")}</legend>
      {fields.map((f, i) => (
        <div key={f.id} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_8rem_8rem_auto] sm:items-start">
          <TextField id={`${uid}-l${i}-acc`} label={ta("account")} error={lineErr(i, "accountId")}>
            <Controller control={control} name={`lines.${i}.accountId` as never} render={({ field }) => (
              <AccountPicker id={`${uid}-l${i}-acc`} value={String(field.value ?? "")} onChange={field.onChange} accounts={data.all} showCode placeholder={ta("chooseAccount")} groupLabel={(c) => tac(`class_${c}` as never)} />
            )} />
          </TextField>
          <TextField id={`${uid}-l${i}-dr`} label={ta("debit")} error={lineErr(i, "debit")}>
            <Controller control={control} name={`lines.${i}.debit` as never} render={({ field }) => <Input id={`${uid}-l${i}-dr`} inputMode="decimal" className="tabular-nums" value={String(field.value ?? "")} onChange={field.onChange} />} />
          </TextField>
          <TextField id={`${uid}-l${i}-cr`} label={ta("credit")} error={lineErr(i, "credit")}>
            <Controller control={control} name={`lines.${i}.credit` as never} render={({ field }) => <Input id={`${uid}-l${i}-cr`} inputMode="decimal" className="tabular-nums" value={String(field.value ?? "")} onChange={field.onChange} />} />
          </TextField>
          <Button type="button" variant="ghost" size="icon" className="sm:mt-6" disabled={fields.length <= 2} onClick={() => remove(i)} aria-label={ta("removeLine", { n: i + 1 })}>
            <Trash2 className="size-4" aria-hidden />
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => append({ accountId: "", debit: "", credit: "", narration: "" } as never)}>
          <Plus className="size-4" aria-hidden />{ta("addLine")}
        </Button>
        {totals ? (
          <p className="text-sm tabular-nums" aria-live="polite">
            {ta("totals", { debit: formatINR(totals.totalDebit), credit: formatINR(totals.totalCredit) })}
            {" · "}
            <span className={totals.balanced ? "text-success" : "text-destructive"}>{totals.balanced ? ta("balanced") : ta("difference", { amount: formatINR(totals.difference) })}</span>
          </p>
        ) : null}
      </div>
      {errors.lines?.message ? <p role="alert" className="text-sm text-destructive">{msg(errors.lines.message)}</p> : null}
    </fieldset>
  );
}

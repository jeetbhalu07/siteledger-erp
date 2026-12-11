"use client";

import { useId, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useForm, useWatch } from "react-hook-form";
import { Repeat2 } from "lucide-react";
import { toast } from "sonner";
import { Link, useRouter } from "@/i18n/navigation";
import { saveQuickEntryAction } from "@/features/accounting/actions";
import type { QuickEntryData } from "@/features/accounting/quick";
import { formatINR } from "@/lib/money";
import { cn } from "@/lib/utils";
import { useRunAction } from "@/components/app/use-run-action";
import { DocumentPicker } from "@/components/app/document-picker";
import { ruleMatches } from "@/modules/approvals/match";
import { useMessage } from "@/components/app/use-message";
import { NativeSelect, TextField, applyFieldErrors } from "@/components/app/form-bits";
import { Amount } from "@/components/app/amount";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

/**
 * Quick entry v2 (doc 10 §2, P2-M5): amount → what for (category buttons) → site → how paid → save.
 * The form states intents only; the server turns the category into the account, checks the site, party and payment
 * mode, warns about a possible duplicate and follows the approval policy. A repeat starts a fresh entry and key.
 */

type Kind = "OUT" | "IN" | "TRANSFER";
const INTENT: Record<Kind, "MONEY_OUT" | "MONEY_IN" | "TRANSFER"> = { OUT: "MONEY_OUT", IN: "MONEY_IN", TRANSFER: "TRANSFER" };
const KIND_OF: Record<string, Kind> = { MONEY_OUT: "OUT", MONEY_IN: "IN", TRANSFER: "TRANSFER" };
const MODES = ["CASH", "BANK", "UPI", "CHEQUE", "OTHER"] as const;
type Mode = (typeof MODES)[number];
type Values = {
  amount: string; categoryId: string; siteId: string; partyId: string; paymentMode: Mode; moneyAccountId: string;
  fromAccountId: string; toAccountId: string; voucherDate: string; narration: string;
};
type Match = { id: string; status: string; createdAt: string };

const cleanAmount = (v: unknown) => String(v ?? "").replace(/[,\s₹]/gu, "");
const STATUS_TONE: Record<string, "success" | "warning" | "neutral" | "danger"> = { POSTED: "success", PENDING_APPROVAL: "warning", APPROVED: "warning", DRAFT: "neutral", REVERSED: "danger" };

export function QuickEntry({ data, initialKind }: { data: QuickEntryData; initialKind: Kind }) {
  const t = useTranslations("quick");
  const te = useTranslations("entries");
  const tc = useTranslations("common");
  const locale = useLocale();
  const msg = useMessage();
  const router = useRouter();
  const uid = useId();
  const { run, pending } = useRunAction();
  const amountRef = useRef<HTMLInputElement | null>(null);
  const nm = (x: { name: string; nameGu: string }) => (locale === "gu" && x.nameGu ? x.nameGu : x.name);

  const repeat = data.repeat;
  const [kind, setKind] = useState<Kind>(repeat ? KIND_OF[repeat.intent] ?? initialKind : initialKind);
  const [clientKey, setClientKey] = useState(() => crypto.randomUUID());
  const [repeatOfId, setRepeatOfId] = useState<string | null>(repeat?.id ?? null);
  const [showAll, setShowAll] = useState(false);
  const [matches, setMatches] = useState<Match[] | null>(null);
  const [lastFinish, setLastFinish] = useState(false);
  // Bill photos uploaded before saving (photo-first); linked to the entry when it is saved.
  const [attachmentIds, setAttachmentIds] = useState<string[]>([]);

  const accountFor = (mode: Mode) => {
    const cash = data.money.filter((m) => m.kind === "cash");
    const bank = data.money.filter((m) => m.kind === "bank");
    const list = mode === "CASH" ? cash : mode === "OTHER" ? data.money : bank;
    const preferred = mode === "CASH" ? data.defaults.cash : data.defaults.bank;
    return list.some((m) => m.id === preferred) ? preferred! : list.length === 1 ? list[0]!.id : "";
  };

  const defaults = useMemo<Values>(() => {
    const p = (repeat?.payload ?? {}) as Record<string, string | null | undefined>;
    const mode = (p.paymentMode as Mode | undefined) ?? (data.money.some((m) => m.kind === "cash") ? "CASH" : "BANK");
    return {
      amount: p.amount ?? "", categoryId: p.categoryId ?? "", siteId: p.siteId ?? data.defaults.siteId, partyId: p.partyId ?? "",
      paymentMode: mode, moneyAccountId: p.moneyAccountId ?? accountFor(mode), fromAccountId: p.fromAccountId ?? data.transferPrefill.fromAccountId ?? "", toAccountId: p.toAccountId ?? data.transferPrefill.toAccountId ?? "",
      // A repeat is a new entry: today's date unless the user changes it.
      voucherDate: data.today, narration: p.narration ?? "",
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repeat?.id]);

  const form = useForm<Values>({ defaultValues: defaults });
  const e = form.formState.errors as Record<string, { message?: string } | undefined>;
  const v = useWatch({ control: form.control }) as Values;
  const direction = kind === "IN" ? "IN" : "OUT";
  const cats = data.categories.filter((c) => c.direction === direction);
  const shown = showAll ? cats : cats.slice(0, data.chips);
  const chosen = data.categories.find((c) => c.id === v.categoryId) ?? null;
  const moneyList = v.paymentMode === "CASH" ? data.money.filter((m) => m.kind === "cash") : v.paymentMode === "OTHER" ? data.money : data.money.filter((m) => m.kind === "bank");
  // Which approval rules this entry would meet (the server decides again on save).
  const amountNow = cleanAmount(v.amount);
  const facts = {
    intent: INTENT[kind], totalAmount: /^\d{1,16}(\.\d{1,2})?$/u.test(amountNow) ? amountNow : "0",
    categoryId: kind === "TRANSFER" ? null : v.categoryId || null, siteId: kind === "TRANSFER" ? null : v.siteId || null, lines: [],
  };
  const matched = data.approvalHints.rules.filter((r) => ruleMatches(r, facts));
  const needsApproval = data.approvalHints.byPolicy || matched.length > 0;
  const needsDocument = matched.some((r) => r.requireDocument) && attachmentIds.length === 0;
  // Recording needs an approved category; a draft category can still be saved as a draft entry.
  const canFinish = data.canFinish && (needsApproval || data.canPost) && (kind === "TRANSFER" || !chosen || chosen.approved) && !needsDocument;

  function switchKind(k: Kind) {
    setKind(k);
    form.setValue("categoryId", "");
    form.clearErrors();
  }

  function payload(x: Values): Record<string, unknown> {
    const base = { voucherDate: x.voucherDate, amount: cleanAmount(x.amount), narration: x.narration, repeatOfId };
    if (kind === "TRANSFER") return { ...base, fromAccountId: x.fromAccountId, toAccountId: x.toAccountId };
    return { ...base, categoryId: x.categoryId || null, siteId: x.siteId || null, partyId: x.partyId || null, paymentMode: x.paymentMode, moneyAccountId: x.moneyAccountId };
  }

  const save = (finish: boolean, confirmDuplicate = false) => form.handleSubmit(async (x) => {
    if (kind !== "TRANSFER" && !x.categoryId) {
      form.setError("categoryId", { message: "errors.required" });
      return;
    }
    setLastFinish(finish);
    const r = await run(() => saveQuickEntryAction({ intent: INTENT[kind], payload: payload(x), clientKey, finish: finish && canFinish, confirmDuplicate, attachmentIds }));
    if (!r.ok) {
      applyFieldErrors(r, form.setError);
      return;
    }
    if (r.data.status === "POSSIBLE_DUPLICATE") {
      setMatches(r.data.matches);
      return;
    }
    setMatches(null);
    toast.success(r.data.status === "POSTED" ? te("recorded") : r.data.status === "PENDING_APPROVAL" ? te("sentForApproval") : te("draftSaved"));
    // Next entry: keep kind, date, site, payment mode and account; new key; no repeat link.
    setClientKey(crypto.randomUUID());
    setRepeatOfId(null);
    setAttachmentIds([]);
    form.reset({ ...x, amount: "", categoryId: "", partyId: "", narration: "" });
    amountRef.current?.focus();
    if (repeat) router.replace("/entries/quick");
    router.refresh();
  });

  const kinds: { k: Kind; label: string; enabled: boolean }[] = [
    { k: "OUT", label: t("kind_OUT"), enabled: true },
    { k: "IN", label: t("kind_IN"), enabled: true },
    { k: "TRANSFER", label: t("kind_TRANSFER"), enabled: data.transferEnabled && data.money.length > 1 },
  ];

  return (
    <div className="grid gap-6">
      {repeat ? <p className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm" role="status">{t("repeating")}</p> : null}
      <form noValidate onSubmit={(ev) => void save(true)(ev)} className="grid gap-5">
        <div role="tablist" aria-label={t("kind")} className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">
          {kinds.filter((x) => x.enabled).map((x) => (
            <button key={x.k} type="button" role="tab" aria-selected={kind === x.k} onClick={() => switchKind(x.k)}
              className={cn("h-10 rounded-lg text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50", kind === x.k ? "bg-background shadow-sm" : "text-muted-foreground")}>
              {x.label}
            </button>
          ))}
        </div>

        {data.canAttach ? (
          <section className="grid gap-2" aria-labelledby={`${uid}-bill`}>
            <h2 id={`${uid}-bill`} className="text-sm font-medium">{t("billPhoto")} <span className="font-normal text-muted-foreground">{t("optional")}</span></h2>
            <DocumentPicker key={clientKey} compact
              onUploaded={(id) => { setAttachmentIds((xs) => [...xs, id]); return true; }}
              onRemove={(id) => setAttachmentIds((xs) => xs.filter((x) => x !== id))} />
          </section>
        ) : null}

        <TextField id={`${uid}-amount`} label={te("amount")} error={e.amount?.message}>
          <div className="relative">
            <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-lg text-muted-foreground" aria-hidden>₹</span>
            <Input id={`${uid}-amount`} inputMode="decimal" autoComplete="off" autoFocus placeholder="0.00" aria-invalid={!!e.amount}
              className="h-14 pl-8 text-2xl font-semibold tabular-nums" {...form.register("amount")}
              ref={(el) => { form.register("amount").ref(el); amountRef.current = el; }} />
          </div>
        </TextField>

        {kind !== "TRANSFER" ? (
          <fieldset className="grid gap-2" aria-describedby={e.categoryId?.message ? `${uid}-cat-err` : undefined}>
            <legend className="mb-1 text-sm font-medium">{kind === "IN" ? t("receivedFor") : t("paidFor")}</legend>
            {cats.length ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {shown.map((c) => (
                  <button key={c.id} type="button" aria-pressed={v.categoryId === c.id}
                    onClick={() => { form.setValue("categoryId", c.id); form.clearErrors("categoryId"); }}
                    className={cn("flex min-h-14 flex-col items-start justify-center rounded-xl border px-3 py-2 text-left text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                      v.categoryId === c.id ? "border-primary bg-primary/10 font-medium" : "hover:bg-muted/50")}>
                    <span className="line-clamp-2">{nm(c)}</span>
                    {!c.approved ? <span className="text-xs text-muted-foreground">{t("notApproved")}</span> : null}
                  </button>
                ))}
              </div>
            ) : (
              <p className="rounded-lg border border-dashed px-3 py-3 text-sm text-muted-foreground">
                {t("noCategories")}{" "}
                {data.canManageCategories ? <Link className="underline underline-offset-2" href="/settings/categories">{t("setUpCategories")}</Link> : null}
              </p>
            )}
            {cats.length > data.chips ? (
              <Button type="button" variant="ghost" size="sm" className="justify-self-start" onClick={() => setShowAll((s) => !s)}>
                {showAll ? t("fewer") : t("more", { n: cats.length - data.chips })}
              </Button>
            ) : null}
            {e.categoryId?.message ? <p id={`${uid}-cat-err`} role="alert" className="text-sm text-destructive">{msg(e.categoryId.message)}</p> : null}
          </fieldset>
        ) : null}

        {kind !== "TRANSFER" ? (
          <>
            {data.sites.length ? (
              <TextField id={`${uid}-site`} label={te("site")} optional={!chosen?.requiresSite} error={e.siteId?.message}>
                <NativeSelect id={`${uid}-site`} className="h-11" aria-invalid={!!e.siteId} {...form.register("siteId")}>
                  <option value="">{te("noSite")}</option>
                  {data.sites.map((s) => <option key={s.id} value={s.id}>{s.code} · {nm(s)}</option>)}
                </NativeSelect>
              </TextField>
            ) : null}

            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">{kind === "IN" ? t("howReceived") : t("howPaid")}</legend>
              <div className="flex flex-wrap gap-2">
                {MODES.map((m) => (
                  <button key={m} type="button" aria-pressed={v.paymentMode === m}
                    onClick={() => { form.setValue("paymentMode", m); form.setValue("moneyAccountId", accountFor(m)); }}
                    className={cn("h-10 rounded-full border px-4 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50", v.paymentMode === m ? "border-primary bg-primary/10 font-medium" : "hover:bg-muted/50")}>
                    {t(`mode_${m}`)}
                  </button>
                ))}
              </div>
              <TextField id={`${uid}-money`} label={kind === "IN" ? te("receivedIn") : te("paidFrom")} error={e.moneyAccountId?.message}>
                <NativeSelect id={`${uid}-money`} className="h-11" aria-invalid={!!e.moneyAccountId} {...form.register("moneyAccountId")}>
                  <option value="">{te("chooseAccount")}</option>
                  {moneyList.map((m) => <option key={m.id} value={m.id}>{nm(m)}</option>)}
                </NativeSelect>
              </TextField>
            </fieldset>

            <TextField id={`${uid}-party`} label={kind === "IN" ? te("fromWhom") : te("toWhom")} optional error={e.partyId?.message}>
              <NativeSelect id={`${uid}-party`} className="h-11" {...form.register("partyId")}>
                <option value="">{t("noParty")}</option>
                {data.parties.map((p) => <option key={p.id} value={p.id}>{nm(p)} · {p.code}</option>)}
              </NativeSelect>
            </TextField>
          </>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField id={`${uid}-from`} label={te("transferFrom")} error={e.fromAccountId?.message}>
              <NativeSelect id={`${uid}-from`} className="h-11" aria-invalid={!!e.fromAccountId} {...form.register("fromAccountId")}>
                <option value="">{te("chooseAccount")}</option>
                {data.money.map((m) => <option key={m.id} value={m.id}>{nm(m)}</option>)}
              </NativeSelect>
            </TextField>
            <TextField id={`${uid}-to`} label={te("transferTo")} error={e.toAccountId?.message}>
              <NativeSelect id={`${uid}-to`} className="h-11" aria-invalid={!!e.toAccountId} {...form.register("toAccountId")}>
                <option value="">{te("chooseAccount")}</option>
                {data.money.map((m) => <option key={m.id} value={m.id}>{nm(m)}</option>)}
              </NativeSelect>
            </TextField>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <TextField id={`${uid}-date`} label={te("date")} error={e.voucherDate?.message}>
            <Input id={`${uid}-date`} type="date" className="h-11" aria-invalid={!!e.voucherDate} {...form.register("voucherDate")} />
          </TextField>
          <TextField id={`${uid}-note`} label={te("note")} optional error={e.narration?.message}>
            <Textarea id={`${uid}-note`} rows={1} className="min-h-11" {...form.register("narration")} />
          </TextField>
        </div>

        {e._?.message ? <p role="alert" className="text-sm text-destructive">{msg(e._.message)}</p> : null}
        {!data.canFinish ? <p className="text-sm text-muted-foreground">{data.activated ? te("draftOnlyNoPermission") : te("draftOnlyNotActive")}</p>
          : needsDocument ? <p className="text-sm font-medium">{t("needsBill")}</p>
          : chosen && !chosen.approved && kind !== "TRANSFER" ? <p className="text-sm text-muted-foreground">{t("draftOnlyCategory")}</p>
          : !canFinish ? <p className="text-sm text-muted-foreground">{te("draftOnlyNoPermission")}</p>
          : needsApproval ? <p className="text-sm text-muted-foreground">{t("willNeedApproval")}</p> : null}

        <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] -mx-1 flex flex-col-reverse gap-2 bg-background/95 px-1 py-2 backdrop-blur sm:static sm:flex-row sm:bg-transparent sm:p-0">
          {canFinish ? (
            <>
              <Button type="button" variant="outline" disabled={pending} onClick={(ev) => void save(false)(ev)}>{te("saveDraft")}</Button>
              <Button type="submit" size="lg" disabled={pending}>{pending ? tc("saving") : needsApproval ? te("sendForApproval") : te("record")}</Button>
            </>
          ) : (
            <Button type="button" size="lg" disabled={pending} onClick={(ev) => void save(false)(ev)}>{pending ? tc("saving") : te("saveDraft")}</Button>
          )}
        </div>
      </form>

      <section className="grid gap-2" aria-labelledby={`${uid}-recent`}>
        <h2 id={`${uid}-recent`} className="text-sm font-medium text-muted-foreground">{t("recent")}</h2>
        {data.recent.length ? (
          <ul className="divide-y rounded-xl border">
            {data.recent.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-3 py-2">
                <Link href={`/entries/${r.id}`} className="grid min-w-0 flex-1 gap-0.5 outline-none focus-visible:underline">
                  <span className="truncate text-sm font-medium">{r.category ? nm(r.category) : t(`kind_${KIND_OF[r.intent] ?? "OUT"}`)}</span>
                  <span className="truncate text-xs text-muted-foreground">{[r.date.split("-").reverse().join("-"), r.site, r.party ? nm(r.party) : null].filter(Boolean).join(" · ")}</span>
                </Link>
                <span className="grid justify-items-end gap-1">
                  <Amount value={r.amount} className="text-sm font-medium" />
                  <StatusBadge tone={STATUS_TONE[r.status] ?? "neutral"}>{te(`status_${r.status}` as never)}</StatusBadge>
                </span>
                {r.canRepeat ? (
                  <Button asChild variant="ghost" size="icon" aria-label={t("repeatOne", { amount: formatINR(r.amount) })}>
                    <Link href={`/entries/quick?repeat=${r.id}`}><Repeat2 className="size-4" aria-hidden /></Link>
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">{t("noRecent")}</p>}
      </section>

      <AlertDialog open={!!matches} onOpenChange={(o) => { if (!o) setMatches(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("duplicateTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("duplicateText")}</AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="grid gap-1 text-sm">
            {(matches ?? []).map((m) => (
              <li key={m.id}><Link className="underline underline-offset-2" href={`/entries/${m.id}`}>{te(`status_${m.status}` as never)} · {new Date(m.createdAt).toLocaleTimeString(locale === "gu" ? "gu-IN" : "en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })}</Link></li>
            ))}
          </ul>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={(ev) => { ev.preventDefault(); void save(lastFinish, true)(); }}>{t("saveAnyway")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

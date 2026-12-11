"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useForm, useWatch } from "react-hook-form";
import { CloudOff, Repeat2 } from "lucide-react";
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
import { useOffline } from "@/components/offline/offline-provider";
import { LocalPhotoPicker, type LocalPhoto } from "@/components/offline/local-photo-picker";
import { enqueue } from "@/lib/offline/queue";
import { META, type OfflineStore } from "@/lib/offline/store";
import { snapshotOf } from "@/lib/offline/snapshot";
import { canEdit, ownerKey, type FormDraft, type Owner } from "@/lib/offline/types";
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
/** Form values from a queued entry's payload (for fixing an entry the office refused). */
function valuesFrom(p: Record<string, unknown>, base: Values): Values {
  const s = (k: string) => (typeof p[k] === "string" ? (p[k] as string) : "");
  return {
    ...base, amount: s("amount"), categoryId: s("categoryId"), siteId: s("siteId"), partyId: s("partyId"),
    paymentMode: (MODES as readonly string[]).includes(s("paymentMode")) ? (s("paymentMode") as Mode) : base.paymentMode,
    moneyAccountId: s("moneyAccountId"), fromAccountId: s("fromAccountId"), toAccountId: s("toAccountId"), voucherDate: s("voucherDate") || base.voucherDate, narration: s("narration"),
  };
}
const STATUS_TONE: Record<string, "success" | "warning" | "neutral" | "danger"> = { POSTED: "success", PENDING_APPROVAL: "warning", APPROVED: "warning", DRAFT: "neutral", REVERSED: "danger" };

const AMOUNT = /^\d{1,16}(\.\d{1,2})?$/u;

/**
 * `local`: the form is shown without a connection (the offline page, from an own device's saved choices). Entries are
 * then only saved on this device. Inside the app the same happens whenever the device is offline, and when an online
 * save gets no answer (same submission id, so the office never gets it twice). Package 5, ADR-0041.
 */
export function QuickEntry({ data, initialKind, local, onSavedLocal }: {
  data: QuickEntryData; initialKind: Kind; local?: { owner: Owner; store: OfflineStore }; onSavedLocal?: () => void;
}) {
  const t = useTranslations("quick");
  const to = useTranslations("offline");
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
  // Offline queue (Package 5).
  const offline = useOffline();
  const queue = local ?? (offline?.supported ? { owner: offline.owner, store: offline.store } : null);
  const localMode = !!local || (!!offline?.supported && !offline.online);
  const [photos, setPhotos] = useState<LocalPhoto[]>([]);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  // Which owner's saved form has been looked at; autosave waits for it so it never clears a form before restoring it.
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  // Photos kept on the device (taken offline) travel only through the queue, even when the connection is back.
  const keepLocal = localMode || !!editingKey || photos.length > 0;
  const search = useSearchParams();
  const editParam = search.get("offline");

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
  const qKey = queue ? ownerKey(queue.owner) : null;
  const ready = !queue || loadedKey === qKey;

  // Load an entry to fix (from the "saved on this phone" list), or bring back a form left unsaved (reload, closed app).
  useEffect(() => {
    if (!queue) return;
    let stop = false;
    void (async () => {
      try {
        if (editParam) {
          const item = await queue.store.item(editParam);
          if (stop) return;
          if (item && item.owner === qKey && (canEdit(item) || (item.state === "saved" && !item.uncertain))) {
            setKind(KIND_OF[item.intent] ?? initialKind);
            form.reset(valuesFrom(item.payload, defaults));
            setClientKey(item.clientKey);
            setAttachmentIds(item.attachmentIds);
            setPhotos((await queue.store.photos(item.clientKey)).filter((p) => item.photoKeys.includes(p.key)).map((p) => ({ key: p.key, blob: p.blob, name: p.name })));
            setEditingKey(item.clientKey);
          } else {
            toast.error(to("cannotEdit"));
          }
        } else if (!repeat) {
          const draft = await queue.store.getMeta<FormDraft>(META.form(qKey!));
          if (stop || !draft) return;
          setKind((draft.kind as Kind) ?? initialKind);
          form.reset({ ...defaults, ...(draft.values as Partial<Values>) });
          setClientKey(draft.clientKey);
          setAttachmentIds(draft.attachmentIds);
          setPhotos((await queue.store.photos(draft.clientKey)).map((p) => ({ key: p.key, blob: p.blob, name: p.name })));
          setRestored(true);
        }
      } finally {
        if (!stop) setLoadedKey(qKey);
      }
    })();
    return () => { stop = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qKey, editParam]);

  // An own device keeps the form's choices so it can open without a connection (no amounts or entries).
  useEffect(() => {
    if (local || !offline?.supported || !offline.ownDevice || !offline.online) return;
    void offline.store.putMeta(META.snapshot(ownerKey(offline.owner)), { owner: ownerKey(offline.owner), savedAt: new Date().toISOString(), data: snapshotOf(data) }).catch(() => undefined);
  }, [local, offline?.supported, offline?.ownDevice, offline?.online, offline?.owner, offline?.store, data]);
  const e = form.formState.errors as Record<string, { message?: string } | undefined>;
  const v = useWatch({ control: form.control }) as Values;

  // Keep the unsaved form on this device (not in memory only), so a reload or a closed browser does not lose it.
  useEffect(() => {
    if (!queue || !ready || editingKey) return;
    const id = window.setTimeout(() => {
      const empty = !cleanAmount(v.amount) && !v.categoryId && !v.narration && photos.length === 0 && attachmentIds.length === 0;
      void (async () => {
        const key = META.form(qKey!);
        if (empty) {
          await queue.store.deleteMeta(key);
          for (const p of await queue.store.photos(clientKey)) await queue.store.deletePhoto(p.key);
          return;
        }
        const keep = new Set(photos.map((p) => p.key));
        const stored = await queue.store.photos(clientKey);
        for (const p of photos) if (!stored.some((x) => x.key === p.key)) await queue.store.putPhoto({ key: p.key, owner: qKey!, itemKey: clientKey, blob: p.blob, name: p.name, attachmentId: null, createdAt: new Date().toISOString() });
        for (const p of stored) if (!keep.has(p.key)) await queue.store.deletePhoto(p.key);
        await queue.store.putMeta(key, { owner: qKey!, clientKey, kind, values: { ...v }, attachmentIds, savedAt: new Date().toISOString() } satisfies FormDraft);
      })().catch(() => toast.error(to("storageFull")));
    }, 400);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, editingKey, qKey, clientKey, kind, photos, attachmentIds, v.amount, v.categoryId, v.siteId, v.partyId, v.paymentMode, v.moneyAccountId, v.fromAccountId, v.toAccountId, v.voucherDate, v.narration]);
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
  const needsDocument = matched.some((r) => r.requireDocument) && attachmentIds.length === 0 && photos.length === 0;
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

  function nextEntry(x: Values) {
    // Next entry: keep kind, date, site, payment mode and account; new key; no repeat link.
    setClientKey(crypto.randomUUID());
    setRepeatOfId(null);
    setAttachmentIds([]);
    setPhotos([]);
    setRestored(false);
    form.reset({ ...x, amount: "", categoryId: "", partyId: "", narration: "" });
    amountRef.current?.focus();
  }

  /** Saves the entry on this device (always a draft when it is sent). Same submission id as the form. */
  async function saveLocal(x: Values, opts: { uncertain?: boolean } = {}) {
    if (!queue) return false;
    const label = (list: { id: string; name: string; nameGu: string }[], id: string) => { const f = list.find((y) => y.id === id); return f ? nm(f) : null; };
    const display = {
      amount: cleanAmount(x.amount), date: x.voucherDate, note: x.narration || null,
      category: kind === "TRANSFER" ? null : label(data.categories, x.categoryId),
      site: kind === "TRANSFER" ? null : label(data.sites, x.siteId),
      party: kind === "TRANSFER" ? null : label(data.parties, x.partyId),
      account: kind === "TRANSFER" ? [label(data.money, x.fromAccountId), label(data.money, x.toAccountId)].filter(Boolean).join(" → ") : label(data.money, x.moneyAccountId),
    };
    try {
      await enqueue(queue.store, queue.owner, { clientKey, intent: INTENT[kind], payload: payload(x), display, attachmentIds, photos, uncertain: opts.uncertain });
      await queue.store.deleteMeta(META.form(ownerKey(queue.owner)));
    } catch (e) {
      toast.error(e instanceof Error && e.message === "offline_not_editable" ? to("cannotEdit") : to("storageFull"));
      return false;
    }
    offline?.changed();
    onSavedLocal?.();
    return true;
  }

  const save = (finish: boolean, confirmDuplicate = false) => form.handleSubmit(async (x) => {
    if (kind !== "TRANSFER" && !x.categoryId) {
      form.setError("categoryId", { message: "errors.required" });
      return;
    }
    if (keepLocal) {
      // Basic checks now; the office checks everything again when the entry is sent.
      let bad = false;
      if (!AMOUNT.test(cleanAmount(x.amount)) || /^0+(\.0+)?$/u.test(cleanAmount(x.amount))) { form.setError("amount", { message: "offline.amountInvalid" }); bad = true; }
      if (!x.voucherDate) { form.setError("voucherDate", { message: "errors.required" }); bad = true; }
      if (kind === "TRANSFER" ? !x.fromAccountId || !x.toAccountId : !x.moneyAccountId) { form.setError(kind === "TRANSFER" ? "fromAccountId" : "moneyAccountId", { message: "errors.required" }); bad = true; }
      if (bad) return;
      if (await saveLocal(x)) {
        toast.success(to("savedOnDevice"));
        if (editingKey) {
          router.push("/entries/offline");
          return;
        }
        nextEntry(x);
      }
      return;
    }
    setLastFinish(finish);
    let r: Awaited<ReturnType<typeof saveQuickEntryAction>>;
    try {
      r = await run(() => saveQuickEntryAction({ intent: INTENT[kind], payload: payload(x), clientKey, finish: finish && canFinish, confirmDuplicate, attachmentIds }));
    } catch {
      // No answer: the office may or may not have it. Keep it on this device under the same id; sending it again
      // returns the same entry if it did arrive, so nothing is entered twice.
      if (queue && (await saveLocal(x, { uncertain: true }))) {
        toast.warning(to("savedAfterNoAnswer"));
        nextEntry(x);
      } else {
        toast.error(msg("errors.INTERNAL"));
      }
      return;
    }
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
    if (queue) void queue.store.deleteMeta(META.form(ownerKey(queue.owner))).catch(() => undefined);
    nextEntry(x);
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
      {localMode ? (
        <p data-testid="offline-banner" className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm" role="status">
          <CloudOff className="mt-0.5 size-4 shrink-0" aria-hidden />{to("formOffline")}
        </p>
      ) : null}
      {editingKey ? <p className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm" role="status">{to("editing")}</p> : null}
      {restored ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm" role="status">
          <span>{to("restored")}</span>
          <Button type="button" size="sm" variant="ghost" onClick={async () => {
            if (queue) {
              for (const p of await queue.store.photos(clientKey)) await queue.store.deletePhoto(p.key);
              await queue.store.deleteMeta(META.form(ownerKey(queue.owner)));
            }
            nextEntry(defaults);
            form.reset(defaults);
          }}>{to("discardRestored")}</Button>
        </div>
      ) : null}
      {!local && offline?.supported && offline.pending > 0 ? (
        <p className="text-sm"><Link className="underline underline-offset-2" href="/entries/offline">{to("pendingLink", { n: offline.pending })}</Link></p>
      ) : null}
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
            {keepLocal ? (
              <>
                <LocalPhotoPicker photos={photos} onChange={setPhotos} />
                {attachmentIds.length ? <p className="text-xs text-muted-foreground">{to("photosUploaded", { n: attachmentIds.length })}</p> : null}
              </>
            ) : (
              <DocumentPicker key={clientKey} compact
                onUploaded={(id) => { setAttachmentIds((xs) => [...xs, id]); return true; }}
                onRemove={(id) => setAttachmentIds((xs) => xs.filter((x) => x !== id))} />
            )}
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
        {keepLocal ? <p className="text-sm text-muted-foreground">{to("willBeDraft")}</p>
          : !data.canFinish ? <p className="text-sm text-muted-foreground">{data.activated ? te("draftOnlyNoPermission") : te("draftOnlyNotActive")}</p>
          : needsDocument ? <p className="text-sm font-medium">{t("needsBill")}</p>
          : chosen && !chosen.approved && kind !== "TRANSFER" ? <p className="text-sm text-muted-foreground">{t("draftOnlyCategory")}</p>
          : !canFinish ? <p className="text-sm text-muted-foreground">{te("draftOnlyNoPermission")}</p>
          : needsApproval ? <p className="text-sm text-muted-foreground">{t("willNeedApproval")}</p> : null}

        <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] -mx-1 flex flex-col-reverse gap-2 bg-background/95 px-1 py-2 backdrop-blur sm:static sm:flex-row sm:bg-transparent sm:p-0">
          {keepLocal ? (
            <Button type="submit" size="lg" disabled={pending || !ready}>{to("saveOnDevice")}</Button>
          ) : canFinish ? (
            <>
              <Button type="button" variant="outline" disabled={pending} onClick={(ev) => void save(false)(ev)}>{te("saveDraft")}</Button>
              <Button type="submit" size="lg" disabled={pending}>{pending ? tc("saving") : needsApproval ? te("sendForApproval") : te("record")}</Button>
            </>
          ) : (
            <Button type="button" size="lg" disabled={pending} onClick={(ev) => void save(false)(ev)}>{pending ? tc("saving") : te("saveDraft")}</Button>
          )}
        </div>
      </form>

      {local ? null : <section className="grid gap-2" aria-labelledby={`${uid}-recent`}>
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
      </section>}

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

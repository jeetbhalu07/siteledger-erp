"use client";

import { useEffect, useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CloudOff, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Link } from "@/i18n/navigation";
import { formatINR } from "@/lib/money";
import { confirmDuplicate, removeItem, retryNow } from "@/lib/offline/queue";
import { canEdit, type QueueItem, type QueueState } from "@/lib/offline/types";
import { useOffline } from "@/components/offline/offline-provider";
import { useMessage } from "@/components/app/use-message";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

const TONE: Record<QueueState, "success" | "warning" | "neutral" | "danger"> = {
  saved: "neutral", waiting: "neutral", syncing: "neutral", synced: "success", review: "warning", failed: "danger", signin: "warning",
};
const KIND: Record<string, string> = { MONEY_OUT: "OUT", MONEY_IN: "IN", TRANSFER: "TRANSFER" };
const ddmmyyyy = (d: string) => d.split("-").reverse().join("-");

export function OfflineQueue() {
  const t = useTranslations("offline");
  const tq = useTranslations("quick");
  const te = useTranslations("entries");
  const tc = useTranslations("common");
  const msg = useMessage();
  const locale = useLocale();
  const uid = useId();
  const o = useOffline();
  const [confirmDelete, setConfirmDelete] = useState<QueueItem | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);

  useEffect(() => {
    void navigator.storage?.persisted?.().then(setPersisted).catch(() => setPersisted(null));
  }, []);

  if (!o) return null;
  if (!o.supported) return <p className="rounded-lg border px-3 py-3 text-sm">{t("notSupported")}</p>;

  const attention = o.items.filter((i) => i.state === "failed" || i.state === "review" || i.state === "signin");
  const waiting = o.items.filter((i) => i.state === "saved" || i.state === "waiting" || i.state === "syncing");
  const sent = o.items.filter((i) => i.state === "synced").reverse();

  async function sendNow() {
    await retryNow(o!.store, o!.owner);
    const r = await o!.syncNow();
    if (r && r.offline) toast.warning(t("stillOffline"));
  }

  const card = (i: QueueItem) => (
    <li key={i.clientKey} className="grid gap-2 px-3 py-3" data-testid="offline-item" data-state={i.state}>
      <div className="flex items-start justify-between gap-3">
        <div className="grid min-w-0 gap-0.5">
          <span className="truncate text-sm font-medium">{i.display.category ?? tq(`kind_${KIND[i.intent] ?? "OUT"}` as never)}</span>
          <span className="truncate text-xs text-muted-foreground">
            {[ddmmyyyy(i.display.date), i.display.site, i.display.party, i.display.account].filter(Boolean).join(" · ")}
          </span>
          {i.display.note ? <span className="truncate text-xs text-muted-foreground">{i.display.note}</span> : null}
          {i.photoKeys.length + i.attachmentIds.length ? <span className="text-xs text-muted-foreground">{t("photoCount", { n: i.photoKeys.length + i.attachmentIds.length })}</span> : null}
        </div>
        <span className="grid justify-items-end gap-1">
          <span className="text-sm font-medium tabular-nums whitespace-nowrap">{formatINR(i.display.amount)}</span>
          {/* An entry the office already had (recorded online, answer lost) shows its real status, not "draft". */}
          <StatusBadge tone={TONE[i.state]}>{i.state === "synced" && i.voucherStatus && i.voucherStatus !== "DRAFT" ? te(`status_${i.voucherStatus}` as never) : t(`state_${i.state}`)}</StatusBadge>
        </span>
      </div>
      {i.state === "failed" && i.error ? <p role="alert" className="text-sm text-destructive">{msg(i.error.messageKey)}</p> : null}
      {i.state === "signin" ? <p className="text-sm">{t("needsSignIn")}</p> : null}
      {i.state === "review" ? (
        <div className="grid gap-1 text-sm">
          <p>{t("reviewText")}</p>
          <ul className="grid gap-0.5">
            {(i.matches ?? []).map((m) => (
              <li key={m.id}><Link className="underline underline-offset-2" href={`/entries/${m.id}`}>{te(`status_${m.status}` as never)} · {new Date(m.createdAt).toLocaleString(locale === "gu" ? "gu-IN" : "en-IN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Kolkata" })}</Link></li>
            ))}
          </ul>
        </div>
      ) : null}
      {i.uncertain && i.state !== "synced" ? <p className="text-xs text-muted-foreground">{t("uncertainHint")}</p> : null}
      <div className="flex flex-wrap gap-2">
        {i.state === "synced" && i.voucherId ? <Button asChild size="sm" variant="outline"><Link href={`/entries/${i.voucherId}`}>{t("openEntry")}</Link></Button> : null}
        {i.state === "review" ? <Button size="sm" onClick={async () => { await confirmDuplicate(o.store, o.owner, i.clientKey); o.changed(); void o.syncNow(); }}>{tq("saveAnyway")}</Button> : null}
        {canEdit(i) ? <Button asChild size="sm" variant="outline"><Link href={`/entries/quick?offline=${i.clientKey}`}>{t("fix")}</Link></Button> : null}
        {i.state !== "syncing" ? (
          <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(i)}>{i.state === "synced" ? t("removeFromList") : t("delete")}</Button>
        ) : null}
      </div>
    </li>
  );

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3 py-3">
        <p className="flex items-center gap-2 text-sm" role="status">
          {o.online ? null : <CloudOff className="size-4" aria-hidden />}
          {o.online ? (o.pending ? t("summaryWaiting", { n: o.pending }) : t("summaryNone")) : t("summaryOffline", { n: o.pending })}
        </p>
        <Button size="sm" disabled={o.syncing || waiting.length + attention.filter((i) => i.state === "signin").length === 0} onClick={() => void sendNow()}>
          <RefreshCw className={o.syncing ? "animate-spin" : undefined} aria-hidden />{o.syncing ? t("sending") : t("sendNow")}
        </Button>
      </div>

      {attention.length ? (
        <section className="grid gap-2" aria-labelledby={`${uid}-att`}>
          <h2 id={`${uid}-att`} className="text-sm font-medium">{t("needsAttention")}</h2>
          <ul className="divide-y rounded-xl border">{attention.map(card)}</ul>
        </section>
      ) : null}

      <section className="grid gap-2" aria-labelledby={`${uid}-wait`}>
        <h2 id={`${uid}-wait`} className="text-sm font-medium">{t("waitingTitle")}</h2>
        {waiting.length ? <ul className="divide-y rounded-xl border">{waiting.map(card)}</ul> : <p className="text-sm text-muted-foreground">{t("nothingWaiting")}</p>}
      </section>

      {sent.length ? (
        <section className="grid gap-2" aria-labelledby={`${uid}-sent`}>
          <div className="flex items-center justify-between gap-2">
            <h2 id={`${uid}-sent`} className="text-sm font-medium">{t("sentTitle")}</h2>
            <Button size="sm" variant="ghost" onClick={async () => { for (const i of sent) await removeItem(o.store, o.owner, i.clientKey); o.changed(); }}>{t("clearSent")}</Button>
          </div>
          <ul className="divide-y rounded-xl border">{sent.map(card)}</ul>
        </section>
      ) : null}

      <section className="grid gap-3 rounded-xl border px-3 py-3" aria-labelledby={`${uid}-device`}>
        <div className="flex items-start justify-between gap-3">
          <div className="grid gap-1">
            <h2 id={`${uid}-device`} className="text-sm font-medium">{t("ownDevice")}</h2>
            <p className="text-sm text-muted-foreground" id={`${uid}-device-hint`}>{t("ownDeviceHint")}</p>
          </div>
          <Switch checked={o.ownDevice} onCheckedChange={(v) => void o.setOwnDevice(v)} aria-labelledby={`${uid}-device`} aria-describedby={`${uid}-device-hint`} />
        </div>
        <p className="text-xs text-muted-foreground">{t("deviceWarning")}</p>
        {persisted === false ? <p className="text-xs text-muted-foreground">{t("notPersisted")}</p> : null}
      </section>

      <AlertDialog open={!!confirmDelete} onOpenChange={(v) => { if (!v) setConfirmDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmDelete?.state === "synced" ? t("removeTitle") : t("deleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmDelete?.state === "synced" ? t("removeText") : confirmDelete?.uncertain ? t("deleteUncertainText") : t("deleteText")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={async () => {
              if (confirmDelete) await removeItem(o.store, o.owner, confirmDelete.clientKey);
              setConfirmDelete(null);
              o.changed();
            }}>{confirmDelete?.state === "synced" ? t("removeFromList") : t("delete")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

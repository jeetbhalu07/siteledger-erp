"use client";

import { useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Camera, FileText, Paperclip, RotateCw, X } from "lucide-react";
import { PHOTO_COMPRESSION } from "@/server/files/purposes";
import { useMessage } from "@/components/app/use-message";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Bill and receipt capture (doc 10 §3, P2-M6): camera or file, compressed in the browser, uploaded with progress and a
 * retry. Photos are turned upright using their orientation and re-encoded (≤ 2000 px, about ≤ 500 KB), which also drops
 * their metadata; the server removes metadata again and checks the real file type. PDFs are sent unchanged.
 */

type Item = { key: string; name: string; status: "working" | "done" | "failed"; pct: number; id?: string; preview?: string; isPdf: boolean; error?: string; file: File };

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

export async function compress(file: File): Promise<Blob> {
  if (file.type === "application/pdf") return file;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("files.badType");
  }
  const scale = Math.min(1, PHOTO_COMPRESSION.maxSide / Math.max(bitmap.width, bitmap.height));
  // Already small and not too large: keep the original pixels (best readability; the server still strips metadata).
  if (scale === 1 && file.size <= PHOTO_COMPRESSION.targetBytes && IMAGE_TYPES.includes(file.type)) {
    bitmap.close();
    return file;
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("files.failed");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  let blob: Blob | null = null;
  // Lower the quality step by step until the target size; text on bills stays readable at these levels.
  for (const q of [0.85, 0.75, 0.65, 0.55]) {
    blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", q));
    if (blob && blob.size <= PHOTO_COMPRESSION.targetBytes) break;
  }
  if (!blob) throw new Error("files.failed");
  return blob;
}

/** A re-encoded photo is a JPEG; an unchanged file (PDF, or a photo already small enough) keeps its own name. */
export function compressedName(file: File, blob: Blob): string {
  const isPdf = file.type === "application/pdf";
  return (isPdf || blob === file ? file.name : `${file.name.replace(/\.[^.]+$/u, "")}.jpg`) || "bill.jpg";
}

function send(blob: Blob, name: string, purpose: string, onProgress: (pct: number) => void): Promise<{ ok: boolean; id?: string; messageKey?: string }> {
  return new Promise((resolve) => {
    const body = new FormData();
    body.append("file", blob, name);
    body.append("purpose", purpose);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/files");
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => {
      try {
        const json = JSON.parse(xhr.responseText) as { ok: boolean; data?: { id: string }; error?: { messageKey: string } };
        resolve({ ok: json.ok, id: json.data?.id, messageKey: json.error?.messageKey });
      } catch {
        resolve({ ok: false });
      }
    };
    xhr.onerror = () => resolve({ ok: false });
    xhr.send(body);
  });
}

/**
 * Upload buttons and the list of files being sent. `onUploaded` receives each finished file id (to link it to an entry
 * now, or to send it with a new entry); `onRemove` lets a not-yet-saved file be dropped again.
 */
export function DocumentPicker({ onUploaded, onRemove, disabled, compact, clearDone, purpose = "entry-document" }: {
  onUploaded: (id: string) => Promise<boolean> | boolean; onRemove?: (id: string) => void; disabled?: boolean; compact?: boolean;
  /** Drop finished files from this list (the page shows them elsewhere once linked). */
  clearDone?: boolean;
  /** Upload purpose (server-checked): bills of an entry, or photos of a cash count. */
  purpose?: "entry-document" | "cash-count-document";
}) {
  const t = useTranslations("documents");
  const msg = useMessage();
  const uid = useId();
  const camera = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>([]);
  const patch = (key: string, p: Partial<Item>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x)));

  async function run(item: Item) {
    patch(item.key, { status: "working", pct: 0, error: undefined });
    try {
      const blob = await compress(item.file);
      const r = await send(blob, compressedName(item.file, blob), purpose, (pct) => patch(item.key, { pct }));
      if (!r.ok || !r.id) {
        patch(item.key, { status: "failed", error: r.messageKey ?? "files.failed" });
        return;
      }
      const linked = await onUploaded(r.id);
      if (linked && clearDone) {
        if (item.preview) URL.revokeObjectURL(item.preview);
        setItems((xs) => xs.filter((x) => x.key !== item.key));
        return;
      }
      patch(item.key, linked ? { status: "done", pct: 100, id: r.id } : { status: "failed", error: "files.failed" });
    } catch (e) {
      patch(item.key, { status: "failed", error: e instanceof Error && e.message.startsWith("files.") ? e.message : "files.failed" });
    }
  }

  function add(input: HTMLInputElement | null) {
    const files = [...(input?.files ?? [])];
    if (input) input.value = "";
    for (const file of files) {
      const isPdf = file.type === "application/pdf";
      const item: Item = { key: crypto.randomUUID(), name: file.name, status: "working", pct: 0, isPdf, file, preview: isPdf ? undefined : URL.createObjectURL(file) };
      setItems((xs) => [...xs, item]);
      void run(item);
    }
  }

  function drop(item: Item) {
    if (item.preview) URL.revokeObjectURL(item.preview);
    setItems((xs) => xs.filter((x) => x.key !== item.key));
    if (item.id) onRemove?.(item.id);
  }

  const busy = items.some((i) => i.status === "working");
  return (
    <div className="grid gap-3">
      <div className={cn("flex flex-wrap gap-2", compact && "gap-1.5")}>
        <input ref={camera} id={`${uid}-camera`} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} onChange={() => add(camera.current)} disabled={disabled} />
        <Button type="button" variant="outline" className="h-11" disabled={disabled} onClick={() => camera.current?.click()}>
          <Camera className="size-4" aria-hidden />{t("takePhoto")}
        </Button>
        <input ref={picker} id={`${uid}-file`} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple className="sr-only" tabIndex={-1}
          aria-label={t("chooseFile")} onChange={() => add(picker.current)} disabled={disabled} />
        <Button type="button" variant="outline" className="h-11" disabled={disabled} onClick={() => picker.current?.click()}>
          <Paperclip className="size-4" aria-hidden />{t("chooseFile")}
        </Button>
      </div>
      {items.length ? (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-live="polite" aria-busy={busy}>
          {items.map((i) => (
            <li key={i.key} className="grid gap-1 rounded-lg border p-2 text-xs">
              <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-md bg-muted">
                {i.preview ? (
                  // eslint-disable-next-line @next/next/no-img-element -- local preview of the user's own file
                  <img src={i.preview} alt={i.name} className="size-full object-cover" />
                ) : <FileText className="size-8 text-muted-foreground" aria-hidden />}
              </div>
              <span className="truncate" title={i.name}>{i.name}</span>
              {i.status === "working" ? (
                <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={t("uploading", { name: i.name })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={i.pct}>
                  <div className="h-full bg-primary transition-[width]" style={{ width: `${i.pct}%` }} />
                </div>
              ) : i.status === "failed" ? (
                <div className="grid gap-1">
                  <span role="alert" className="text-destructive">{msg(i.error ?? "files.failed", { max: "10 MB" })}</span>
                  <div className="flex gap-1">
                    <Button type="button" size="sm" variant="outline" className="h-9" onClick={() => void run(i)}><RotateCw className="size-3.5" aria-hidden />{t("retry")}</Button>
                    <Button type="button" size="sm" variant="ghost" className="h-9" onClick={() => drop(i)} aria-label={t("removeOne", { name: i.name })}><X className="size-3.5" aria-hidden /></Button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-1">
                  <span className="text-muted-foreground">{t("uploaded")}</span>
                  {onRemove ? (
                    <Button type="button" size="icon" variant="ghost" className="size-9" onClick={() => drop(i)} aria-label={t("removeOne", { name: i.name })}><X className="size-4" aria-hidden /></Button>
                  ) : null}
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Camera, FileText, Paperclip, X } from "lucide-react";
import { compress, compressedName } from "@/components/app/document-picker";
import { useMessage } from "@/components/app/use-message";
import { Button } from "@/components/ui/button";

/**
 * Bill photos without a connection (Package 5). Each photo is compressed and turned upright in the browser exactly as
 * for an upload (which also drops its metadata), then kept on this device with the entry and uploaded when it is sent.
 * The server checks and cleans it again then. A full device shows an error and keeps the form as it is.
 */
export type LocalPhoto = { key: string; blob: Blob; name: string };

export function LocalPhotoPicker({ photos, onChange, disabled }: { photos: LocalPhoto[]; onChange: (p: LocalPhoto[]) => void; disabled?: boolean }) {
  const t = useTranslations("documents");
  const to = useTranslations("offline");
  const msg = useMessage();
  const uid = useId();
  const camera = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Local previews; released when the photos change or the picker goes away.
  const urls = useMemo(() => {
    const next: Record<string, string> = {};
    for (const p of photos) if (p.blob.type.startsWith("image/")) next[p.key] = URL.createObjectURL(p.blob);
    return next;
  }, [photos]);
  useEffect(() => () => { for (const u of Object.values(urls)) URL.revokeObjectURL(u); }, [urls]);

  async function add(input: HTMLInputElement | null) {
    const files = [...(input?.files ?? [])];
    if (input) input.value = "";
    setError(null);
    setBusy(true);
    const added: LocalPhoto[] = [];
    for (const file of files) {
      try {
        const blob = await compress(file);
        added.push({ key: crypto.randomUUID(), blob, name: compressedName(file, blob) });
      } catch (e) {
        setError(e instanceof Error && e.message.startsWith("files.") ? e.message : "files.failed");
      }
    }
    setBusy(false);
    if (added.length) onChange([...photos, ...added]);
  }

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-1.5">
        <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} onChange={() => void add(camera.current)} disabled={disabled} />
        <Button type="button" variant="outline" className="h-11" disabled={disabled || busy} onClick={() => camera.current?.click()}>
          <Camera className="size-4" aria-hidden />{t("takePhoto")}
        </Button>
        <input ref={picker} id={`${uid}-file`} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple className="sr-only" tabIndex={-1}
          aria-label={t("chooseFile")} onChange={() => void add(picker.current)} disabled={disabled} />
        <Button type="button" variant="outline" className="h-11" disabled={disabled || busy} onClick={() => picker.current?.click()}>
          <Paperclip className="size-4" aria-hidden />{t("chooseFile")}
        </Button>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{msg(error, { max: "10 MB" })}</p> : null}
      {photos.length ? (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-live="polite">
          {photos.map((p) => (
            <li key={p.key} className="grid gap-1 rounded-lg border p-2 text-xs">
              <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-md bg-muted">
                {urls[p.key] ? (
                  // eslint-disable-next-line @next/next/no-img-element -- local preview of the user's own photo
                  <img src={urls[p.key]} alt={p.name} className="size-full object-cover" />
                ) : <FileText className="size-8 text-muted-foreground" aria-hidden />}
              </div>
              <span className="truncate" title={p.name}>{p.name}</span>
              <div className="flex items-center justify-between gap-1">
                <span className="text-muted-foreground">{to("photoOnDevice")}</span>
                <Button type="button" size="icon" variant="ghost" className="size-9" onClick={() => onChange(photos.filter((x) => x.key !== p.key))} aria-label={t("removeOne", { name: p.name })}>
                  <X className="size-4" aria-hidden />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Camera, FileText, Trash2, Upload } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { archiveSiteFileAction, linkSiteFileAction } from "@/features/sites/actions";
import { ReasonDialog } from "@/components/app/reason-dialog";
import { useMessage } from "@/components/app/use-message";
import { Button } from "@/components/ui/button";

type SiteFile = { id: string; kind: string; fileName: string; mime: string; size: number; at: string };

/** Uploads with a progress bar (XHR), then links the file to the site on the server. */
function upload(file: File, purpose: string, onProgress: (pct: number) => void): Promise<{ ok: boolean; id?: string; messageKey?: string }> {
  return new Promise((resolve) => {
    const body = new FormData();
    body.append("file", file);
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

export function SiteFiles({ siteId, files, canPhoto, canDocument, canArchive }: { siteId: string; files: SiteFile[]; canPhoto: boolean; canDocument: boolean; canArchive: boolean }) {
  const t = useTranslations("sites");
  const tf = useTranslations("files");
  const msg = useMessage();
  const router = useRouter();
  const photo = useRef<HTMLInputElement>(null);
  const doc = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);

  const send = async (input: HTMLInputElement | null, kind: "PHOTO" | "DOCUMENT") => {
    const file = input?.files?.[0];
    if (!file) return;
    setProgress(0);
    try {
      const up = await upload(file, kind === "PHOTO" ? "site-photo" : "site-document", setProgress);
      if (!up.ok || !up.id) {
        toast.error(up.messageKey === "files.tooLarge" ? tf("tooLarge", { max: kind === "PHOTO" ? "8 MB" : "10 MB" }) : up.messageKey ? msg(up.messageKey) : tf("failed"));
        return;
      }
      const r = await linkSiteFileAction({ siteId, attachmentId: up.id, kind });
      if (r.ok) { toast.success(t("fileAdded")); router.refresh(); } else toast.error(msg(r.error.messageKey));
    } finally {
      setProgress(null);
      if (input) input.value = "";
    }
  };

  return (
    <div className="grid gap-4">
      {canPhoto || canDocument ? (
        <div className="flex flex-wrap gap-2">
          {canPhoto ? (
            <>
              <input ref={photo} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="sr-only" id={`photo-${siteId}`} onChange={() => send(photo.current, "PHOTO")} />
              <Button asChild className="h-11" disabled={progress != null}><label htmlFor={`photo-${siteId}`} className="cursor-pointer"><Camera className="size-4" aria-hidden />{t("addPhoto")}</label></Button>
            </>
          ) : null}
          {canDocument ? (
            <>
              <input ref={doc} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="sr-only" id={`doc-${siteId}`} onChange={() => send(doc.current, "DOCUMENT")} />
              <Button asChild variant="outline" className="h-11" disabled={progress != null}><label htmlFor={`doc-${siteId}`} className="cursor-pointer"><Upload className="size-4" aria-hidden />{t("addDocument")}</label></Button>
            </>
          ) : null}
        </div>
      ) : null}
      {progress != null ? (
        <div className="grid gap-1" aria-live="polite">
          <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label={t("uploading")}>
            <div className="h-full bg-primary transition-[width]" style={{ width: `${progress}%` }} />
          </div>
          <span className="text-xs text-muted-foreground">{t("uploadingPct", { pct: progress })}</span>
        </div>
      ) : null}
      {files.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("noFiles")}</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {files.map((f) => (
            <li key={f.id} className="grid gap-1 rounded-lg border p-2 text-xs">
              <a href={`/api/files/${f.id}`} target="_blank" rel="noopener" className="block overflow-hidden rounded-md bg-muted outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                {f.mime.startsWith("image/") ? (
                  // eslint-disable-next-line @next/next/no-img-element -- private, authenticated file route
                  <img src={`/api/files/${f.id}`} alt={f.fileName} loading="lazy" className="aspect-square w-full object-cover" />
                ) : (
                  <span className="flex aspect-square items-center justify-center"><FileText className="size-8 text-muted-foreground" aria-hidden /></span>
                )}
              </a>
              <div className="flex items-center justify-between gap-1">
                <span className="min-w-0 truncate" title={f.fileName}>{f.fileName}</span>
                {canArchive ? (
                  <ReasonDialog
                    trigger={<Button size="icon" variant="ghost" className="size-8" aria-label={t("removeFile")}><Trash2 className="size-4" aria-hidden /></Button>}
                    title={t("removeFile")} description={t("removeFileNote")} confirmLabel={t("removeFile")} destructive
                    onConfirm={async (reason) => { const r = await archiveSiteFileAction({ siteId, attachmentId: f.id, reason }); if (r.ok) router.refresh(); return r; }}
                  />
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

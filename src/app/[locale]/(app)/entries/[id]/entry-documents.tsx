"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { FileText, Trash2 } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { linkEntryDocumentsAction, removeEntryDocumentAction } from "@/features/attachments/actions";
import { DocumentPicker } from "@/components/app/document-picker";
import { ReasonDialog } from "@/components/app/reason-dialog";
import { useMessage } from "@/components/app/use-message";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/dates";

type Doc = { id: string; fileName: string; mime: string; size: number; takenAt: string | null; createdAt: string };

/** Bills and receipts of an entry. Adding is allowed until the entry is closed; removing only while it is a draft. */
export function EntryDocuments({ entryId, documents, canAdd, canRemove }: { entryId: string; documents: Doc[]; canAdd: boolean; canRemove: boolean }) {
  const t = useTranslations("documents");
  const msg = useMessage();
  const router = useRouter();

  const link = async (id: string) => {
    const r = await linkEntryDocumentsAction({ voucherId: entryId, attachmentIds: [id] });
    if (!r.ok) {
      toast.error(msg(r.error.messageKey));
      return false;
    }
    toast.success(t("added"));
    router.refresh();
    return true;
  };

  return (
    <div className="grid gap-4">
      {documents.length ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {documents.map((d) => (
            <li key={d.id} className="grid gap-1 rounded-lg border p-2 text-xs">
              <a href={`/api/files/${d.id}`} target="_blank" rel="noopener" className="block overflow-hidden rounded-md bg-muted outline-none focus-visible:ring-3 focus-visible:ring-ring/50" aria-label={t("open", { name: d.fileName })}>
                {d.mime.startsWith("image/") ? (
                  // eslint-disable-next-line @next/next/no-img-element -- private, authenticated file route
                  <img src={`/api/files/${d.id}`} alt={d.fileName} loading="lazy" className="aspect-[4/3] w-full object-cover" />
                ) : (
                  <span className="flex aspect-[4/3] items-center justify-center"><FileText className="size-8 text-muted-foreground" aria-hidden /></span>
                )}
              </a>
              <div className="flex items-start justify-between gap-1">
                <span className="grid min-w-0">
                  <span className="truncate" title={d.fileName}>{d.fileName}</span>
                  <span className="text-muted-foreground">{d.takenAt ? t("takenAt", { at: d.takenAt.slice(0, 10).split("-").reverse().join("-") }) : formatDateTime(d.createdAt)}</span>
                </span>
                {canRemove ? (
                  <ReasonDialog
                    trigger={<Button size="icon" variant="ghost" className="size-9" aria-label={t("removeOne", { name: d.fileName })}><Trash2 className="size-4" aria-hidden /></Button>}
                    title={t("removeTitle")} description={t("removeBody")} confirmLabel={t("remove")} destructive
                    onConfirm={async (reason) => { const r = await removeEntryDocumentAction({ voucherId: entryId, attachmentId: d.id, reason }); if (r.ok) router.refresh(); return r; }}
                  />
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted-foreground">{t("none")}</p>}
      {canAdd ? <DocumentPicker onUploaded={link} clearDone /> : null}
    </div>
  );
}

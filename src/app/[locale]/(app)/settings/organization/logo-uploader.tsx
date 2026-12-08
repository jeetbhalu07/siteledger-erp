"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ImageIcon, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { useMessage } from "@/components/app/use-message";
import { useRunAction } from "@/components/app/use-run-action";
import { useRouter } from "@/i18n/navigation";
import { setOrganizationLogoAction } from "@/features/organization/actions";

const MAX_BYTES = 2 * 1024 * 1024;
const TYPES = ["image/png", "image/jpeg", "image/webp"];

export function LogoUploader({ logoId }: { logoId: string | null }) {
  const t = useTranslations();
  const msg = useMessage();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const { run, pending } = useRunAction();
  const [uploading, setUploading] = useState(false);

  async function onFile(file: File | undefined) {
    if (!file) return;
    // Client checks are for convenience only; the server re-validates size and real content type.
    if (!TYPES.includes(file.type)) return toast.error(t("files.badType"));
    if (file.size > MAX_BYTES) return toast.error(t("files.tooLarge", { max: "2 MB" }));
    setUploading(true);
    try {
      const body = new FormData();
      body.set("purpose", "org-logo");
      body.set("file", file);
      const res = await fetch("/api/files", { method: "POST", body });
      const json = (await res.json().catch(() => null)) as { ok: boolean; data?: { id: string }; error?: { messageKey: string } } | null;
      if (!json?.ok || !json.data) {
        toast.error(json?.error?.messageKey === "files.tooLarge" ? t("files.tooLarge", { max: "2 MB" }) : json?.error ? msg(json.error.messageKey) : t("files.failed"));
        return;
      }
      const id = json.data.id;
      const r = await run(() => setOrganizationLogoAction({ attachmentId: id }), { success: t("organization.updated") });
      if (r.ok) router.refresh();
    } finally {
      setUploading(false);
      if (input.current) input.current.value = "";
    }
  }

  async function remove() {
    const r = await run(() => setOrganizationLogoAction({ attachmentId: null }), { success: t("organization.updated") });
    if (r.ok) router.refresh();
  }

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
      <div className="flex size-20 items-center justify-center overflow-hidden rounded-xl border bg-muted/40">
        {logoId ? (
          // eslint-disable-next-line @next/next/no-img-element -- authenticated, encrypted file served by the app
          <img src={`/api/files/${logoId}`} alt={t("organization.logo")} className="size-full object-contain" />
        ) : (
          <ImageIcon className="size-6 text-muted-foreground" aria-hidden />
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <input ref={input} type="file" accept={TYPES.join(",")} className="sr-only" id="logo-file" onChange={(e) => void onFile(e.target.files?.[0])} />
        <Button type="button" variant="outline" disabled={uploading || pending} onClick={() => input.current?.click()}>
          <Upload />
          {uploading ? t("organization.uploading") : logoId ? t("organization.replaceLogo") : t("organization.uploadLogo")}
        </Button>
        {logoId ? (
          <ConfirmDialog
            trigger={<Button type="button" variant="ghost" disabled={pending}>{t("organization.removeLogo")}</Button>}
            title={t("organization.removeLogo")}
            description={t("organization.logoHelp")}
            confirmLabel={t("organization.removeLogo")}
            destructive
            onConfirm={remove}
          />
        ) : null}
      </div>
    </div>
  );
}

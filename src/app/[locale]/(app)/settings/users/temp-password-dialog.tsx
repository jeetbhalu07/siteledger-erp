"use client";

import { useTranslations } from "next-intl";
import { Copy, KeyRound } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

export function TempPasswordDialog({ value, name, onClose }: { value: string | null; name: string; onClose: () => void }) {
  const t = useTranslations();
  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <div className="mb-1 flex size-9 items-center justify-center rounded-full bg-primary/10 text-primary">
            <KeyRound className="size-5" aria-hidden />
          </div>
          <DialogTitle>{t("users.tempPasswordTitle")}</DialogTitle>
          <DialogDescription>{t("users.tempPasswordHelp", { name })}</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2 rounded-lg border bg-muted/40 p-3">
          <code className="flex-1 font-mono text-lg tracking-wider select-all">{value}</code>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("common.copy")}
            onClick={() => value && void navigator.clipboard.writeText(value).then(() => toast.success(t("common.copied")))}
          >
            <Copy />
          </Button>
        </div>
        <DialogFooter>
          <Button onClick={onClose}>{t("common.close")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

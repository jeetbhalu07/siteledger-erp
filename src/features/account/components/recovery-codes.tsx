"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

export function RecoveryCodes({ codes, onAcknowledge }: { codes: string[]; onAcknowledge: () => void }) {
  const t = useTranslations();
  const [ack, setAck] = useState(false);
  return (
    <div className="grid gap-4">
      <div>
        <h3 className="font-medium">{t("mfa.recoveryTitle")}</h3>
        <p className="text-sm text-muted-foreground">{t("mfa.recoveryHelp")}</p>
      </div>
      <ol className="grid grid-cols-2 gap-2 rounded-lg border bg-muted/40 p-3 font-mono text-sm tabular">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ol>
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void navigator.clipboard.writeText(codes.join("\n")).then(() => toast.success(t("common.copied")))}
        >
          <Copy /> {t("common.copy")}
        </Button>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="ack-codes" checked={ack} onCheckedChange={(v) => setAck(v === true)} />
        <Label htmlFor="ack-codes">{t("mfa.recoveryAck")}</Label>
      </div>
      <div>
        <Button type="button" disabled={!ack} onClick={onAcknowledge}>
          {t("common.continue")}
        </Button>
      </div>
    </div>
  );
}

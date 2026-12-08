"use client";

import { useTranslations } from "next-intl";
import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useRunAction } from "@/components/app/use-run-action";
import { verifyAuditChainAction } from "@/features/audit/actions";

export function VerifyChainButton() {
  const t = useTranslations("audit");
  const { run, pending } = useRunAction();
  async function verify() {
    const r = await run(() => verifyAuditChainAction({}));
    if (!r.ok) return;
    if (r.data.brokenSeq === null) toast.success(t("intact", { count: r.data.checked }));
    else toast.error(t("broken", { seq: r.data.brokenSeq }), { duration: Infinity });
  }
  return (
    <Button variant="outline" onClick={verify} disabled={pending}>
      <ShieldCheck />
      {pending ? t("verifying") : t("verify")}
    </Button>
  );
}

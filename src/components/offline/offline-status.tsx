"use client";

import { useTranslations } from "next-intl";
import { CloudOff, CloudUpload, TriangleAlert } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { useOffline } from "./offline-provider";

/** Header indicator: offline, entries waiting to be sent, or entries that need attention (Package 5). */
export function OfflineStatus({ always }: { always: boolean }) {
  const t = useTranslations("offline");
  const o = useOffline();
  if (!o?.supported) return null;
  const attention = o.items.filter((i) => i.state === "failed" || i.state === "review" || i.state === "signin").length;
  const waiting = o.pending - attention;
  // Shown only when there is something to say: offline (for people who can make entries), or entries on the device.
  if (o.pending === 0 && (o.online || !always)) return null;
  const label = !o.online
    ? (o.pending ? t("statusOfflineWaiting", { n: o.pending }) : t("statusOffline"))
    : attention ? t("statusAttention", { n: attention }) : t("statusWaiting", { n: waiting });
  const Icon = !o.online ? CloudOff : attention ? TriangleAlert : CloudUpload;
  return (
    <Link href="/entries/offline" data-testid="offline-status"
      className={cn("inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        attention ? "border-destructive/40 bg-destructive/10 text-destructive" : !o.online ? "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300" : "bg-muted")}>
      <Icon className="size-4" aria-hidden />
      <span>{label}</span>
    </Link>
  );
}

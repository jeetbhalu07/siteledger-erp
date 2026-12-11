"use client";

import { Suspense, useEffect, useState } from "react";
import { useNavigatorOnline } from "@/components/offline/offline-provider";
import { useTranslations } from "next-intl";
import { CloudOff } from "lucide-react";
import { formatINR } from "@/lib/money";
import { META, idbStore, offlineSupported } from "@/lib/offline/store";
import { listItems } from "@/lib/offline/queue";
import { istToday } from "@/lib/offline/snapshot";
import { isUnsent, ownerKey, type DeviceMeta, type FormSnapshot, type Owner, type QueueItem } from "@/lib/offline/types";
import type { QuickEntryData } from "@/features/accounting/quick";
import { StepUpProvider } from "@/components/app/step-up";
import { Button } from "@/components/ui/button";
import { QuickEntry } from "../(app)/entries/quick/quick-entry";

/**
 * Without a connection (Package 5). On a device its owner marked as their own, this shows their unsent entries and the
 * entry form from the saved choices; entries are saved on this device only. On any other device it only says that the
 * device is offline. Nothing is sent from here: the app sends after sign-in, and the office checks everything again.
 */
type Home = { owner: Owner; device: DeviceMeta; data: QuickEntryData | null; items: QueueItem[] } | "none";

/** What this device may show without a connection: only for a device its owner marked as their own. */
async function readHome(): Promise<Home> {
  const device = offlineSupported() ? await idbStore.getMeta<DeviceMeta>(META.device) : null;
  if (!device || !device.ownDevice) return "none";
  const owner = { userId: device.userId, orgId: device.orgId };
  const snap = await idbStore.getMeta<FormSnapshot>(META.snapshot(ownerKey(owner)));
  const data = snap ? ({ ...(snap.data as QuickEntryData), today: istToday() }) : null;
  return { owner, device, data, items: (await listItems(idbStore, owner)).filter(isUnsent) };
}

export function OfflineHome() {
  const t = useTranslations("offline");
  const [state, setState] = useState<Home | null>(null);
  const [version, setVersion] = useState(0);
  const online = useNavigatorOnline();

  useEffect(() => {
    let stop = false;
    void readHome().then((h) => { if (!stop) setState(h); });
    return () => { stop = true; };
  }, [version]);

  return (
    <div className="grid gap-5">
      <div className="grid gap-2 rounded-xl border bg-background px-4 py-4">
        <h1 className="flex items-center gap-2 text-lg font-semibold"><CloudOff className="size-5" aria-hidden />{t("pageTitle")}</h1>
        <p className="text-sm text-muted-foreground" role="status">{online ? t("backOnline") : t("pageText")}</p>
        <div>
          <Button variant={online ? "default" : "outline"} onClick={() => window.location.reload()}>
            {online ? t("openApp") : t("tryAgain")}
          </Button>
        </div>
      </div>

      {state && state !== "none" ? (
        <>
          <section className="grid gap-2 rounded-xl border bg-background px-4 py-4" aria-label={t("waitingTitle")}>
            <p className="text-sm">{t("signedInAs", { user: state.device.userName, org: state.device.orgName })}</p>
            <p className="text-sm font-medium" data-testid="offline-home-count">{t("summaryOffline", { n: state.items.length })}</p>
            {state.items.length ? (
              <ul className="divide-y rounded-lg border">
                {state.items.map((i) => (
                  <li key={i.clientKey} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <span className="truncate">{[i.display.category, i.display.date.split("-").reverse().join("-")].filter(Boolean).join(" · ")}</span>
                    <span className="tabular-nums">{formatINR(i.display.amount)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
          {state.data ? (
            <section className="grid gap-3 rounded-xl border bg-background px-4 py-4">
              <h2 className="text-base font-semibold">{t("newEntryOffline")}</h2>
              <StepUpProvider totpEnabled={false}>
                <Suspense>
                  <QuickEntry data={state.data} initialKind="OUT" local={{ owner: state.owner, store: idbStore }} onSavedLocal={() => setVersion((n) => n + 1)} />
                </Suspense>
              </StepUpProvider>
            </section>
          ) : <p className="text-sm text-muted-foreground">{t("noSnapshot")}</p>}
        </>
      ) : state === "none" ? <p className="text-sm text-muted-foreground">{t("notOwnDevice")}</p> : null}
    </div>
  );
}

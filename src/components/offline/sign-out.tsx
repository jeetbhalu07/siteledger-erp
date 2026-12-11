"use client";

import { useCallback, useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { signOutAction } from "@/features/auth/actions";
import { META, idbStore, offlineSupported } from "@/lib/offline/store";
import { clearOnSignOut, userItems } from "@/lib/offline/queue";
import { isUnsent, type DeviceMeta, type Owner } from "@/lib/offline/types";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useOffline } from "./offline-provider";

/**
 * Sign-out that never silently loses unsent entries (ADR-0035, ADR-0041). With nothing unsent, this person's device data
 * (sent history, form snapshot, unsaved form, device marker) is removed and the session ends. With unsent entries the
 * person chooses: send now, delete them and sign out, or stay signed in.
 */
export function useSignOut(explicitOwner?: Owner) {
  const t = useTranslations("offline");
  const tc = useTranslations("common");
  const locale = useLocale();
  const offline = useOffline();
  const [pending, start] = useTransition();
  const [unsent, setUnsent] = useState(0);
  const [owner, setOwner] = useState<Owner | null>(null);

  const finish = useCallback((o: Owner | null, discardUnsent: boolean) => start(async () => {
    if (o && offlineSupported()) await clearOnSignOut(idbStore, o, { discardUnsent });
    await signOutAction(locale);
  }), [locale]);

  const request = useCallback(() => start(async () => {
    let o = explicitOwner ?? offline?.owner ?? null;
    if (!o && offlineSupported()) {
      const d = await idbStore.getMeta<DeviceMeta>(META.device);
      o = d ? { userId: d.userId, orgId: d.orgId } : null;
    }
    const n = o && offlineSupported() ? (await userItems(idbStore, o.userId)).filter(isUnsent).length : 0;
    setOwner(o);
    if (n === 0) {
      if (o && offlineSupported()) await clearOnSignOut(idbStore, o, { discardUnsent: false });
      await signOutAction(locale);
      return;
    }
    setUnsent(n);
  }), [explicitOwner, offline?.owner, locale]);

  const dialog = (
    <AlertDialog open={unsent > 0} onOpenChange={(o) => { if (!o) setUnsent(0); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("signOutTitle", { n: unsent })}</AlertDialogTitle>
          <AlertDialogDescription>{t("signOutText")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2 sm:flex-col sm:items-stretch">
          {offline ? (
            <Button disabled={pending || offline.syncing} onClick={async () => {
              await offline.syncNow();
              setUnsent((await userItems(idbStore, offline.owner.userId)).filter(isUnsent).length);
            }}>{t("sendNow")}</Button>
          ) : null}
          <Button variant="destructive" disabled={pending} onClick={() => finish(owner, true)}>{t("deleteAndSignOut", { n: unsent })}</Button>
          <AlertDialogCancel disabled={pending}>{tc("cancel")}</AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { request, pending, dialog };
}

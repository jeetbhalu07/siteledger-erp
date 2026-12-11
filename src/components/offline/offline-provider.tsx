"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { META, idbStore, offlineSupported, type OfflineStore } from "@/lib/offline/store";
import { listItems, pendingCount } from "@/lib/offline/queue";
import { exclusive, recoverInterrupted, syncOwner, type SyncReport } from "@/lib/offline/sync";
import { browserTransport } from "@/lib/offline/transport";
import { ownerKey, type DeviceMeta, type Owner, type QueueItem } from "@/lib/offline/types";

/**
 * Offline queue for the signed-in person and organization (Package 5, ADR-0035, ADR-0041).
 * - Registers the service worker (offline page and static files only; never signed-in pages or API answers).
 * - Sends waiting entries while the app is open: at start, on reconnect, when the tab is shown again, every half
 *   minute while entries wait, and on "Send now". Background sync is not used.
 * - Shows only this owner's entries; another organization's are paused and hidden.
 */

type OfflineApi = {
  supported: boolean;
  online: boolean;
  owner: Owner;
  store: OfflineStore;
  items: QueueItem[];
  pending: number;
  syncing: boolean;
  ownDevice: boolean;
  lastReport: SyncReport | null;
  setOwnDevice(v: boolean): Promise<void>;
  syncNow(): Promise<SyncReport | null>;
  refresh(): Promise<void>;
  changed(): void;
};

/**
 * The context value never changes for an owner: state reaches components through a subscription, not through
 * context. A changing context value would propagate into streamed parts of the page that are still hydrating, and
 * React would then throw their server HTML away and render them again in the browser (leaving the late server copy
 * hidden in the page). Subscriptions only re-render components that are already hydrated.
 */
type Hub = {
  subscribe(cb: () => void): () => void;
  get(): OfflineApi;
  initial: OfflineApi;
  publish(next: OfflineApi): void;
};

function createHub(initial: OfflineApi): Hub {
  let current = initial;
  const listeners = new Set<() => void>();
  return {
    subscribe(cb) { listeners.add(cb); return () => { listeners.delete(cb); }; },
    get: () => current,
    initial,
    publish(next) { current = next; for (const cb of listeners) cb(); },
  };
}

const OfflineContext = createContext<Hub | null>(null);
const CHANNEL = "siteledger-offline";
const LOCK = "siteledger-offline-sync";
/** Technical retry period while entries wait (not a business rule). */
const RETRY_MS = 30_000;

const noSubscribe = () => () => undefined;
function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => { window.removeEventListener("online", cb); window.removeEventListener("offline", cb); };
}
/** The browser's own online flag (it can say "online" while the office cannot be reached; see `unreachable`). */
export function useNavigatorOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}

const noHub = () => null;
export function useOffline(): OfflineApi | null {
  const hub = useContext(OfflineContext);
  return useSyncExternalStore(hub ? hub.subscribe : noSubscribe, hub ? hub.get : noHub, hub ? () => hub.initial : noHub);
}

export function OfflineProvider({ owner, names, children }: { owner: Owner; names: { user: string; org: string }; children: ReactNode }) {
  const t = useTranslations("offline");
  const supported = useSyncExternalStore(noSubscribe, offlineSupported, () => false);
  const navOnline = useNavigatorOnline();
  // The last send got no answer although the browser says it is online (weak signal, office unreachable).
  const [unreachable, setUnreachable] = useState(false);
  const online = navOnline && !unreachable;
  const [items, setItems] = useState<QueueItem[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [ownDevice, setOwn] = useState(false);
  const [lastReport, setLastReport] = useState<SyncReport | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const channel = useRef<BroadcastChannel | null>(null);
  const store = idbStore;
  const key = ownerKey(owner);

  const refresh = useCallback(async () => {
    if (!offlineSupported()) return;
    setItems(await listItems(store, owner));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const changed = useCallback(() => {
    channel.current?.postMessage({ type: "changed", owner: key });
    void refresh();
  }, [key, refresh]);

  const syncNow = useCallback(async () => {
    if (!offlineSupported()) return null;
    setSyncing(true);
    try {
      const report = await exclusive(LOCK, async () => {
        await recoverInterrupted(store, owner);
        return syncOwner(store, owner, browserTransport, { force: true });
      });
      if (report) {
        setLastReport(report);
        if (report.sent) setAnnouncement(t("announceSent", { n: report.sent }));
        else if (report.signin) setAnnouncement(t("announceSignIn"));
        else if (report.failed || report.review) setAnnouncement(t("announceAttention", { n: report.failed + report.review }));
        setUnreachable(report.offline);
      }
      return report;
    } finally {
      setSyncing(false);
      changed();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, changed, t]);

  // Device marker, service worker, first load.
  useEffect(() => {
    if (!offlineSupported()) return;
    let cancelled = false;
    void (async () => {
      const prev = await store.getMeta<DeviceMeta>(META.device);
      const own = !!prev && prev.userId === owner.userId && prev.ownDevice;
      await store.putMeta(META.device, { userId: owner.userId, orgId: owner.orgId, userName: names.user, orgName: names.org, ownDevice: own, updatedAt: new Date().toISOString() } satisfies DeviceMeta);
      if (cancelled) return;
      setOwn(own);
      await refresh();
      // Ask the browser not to evict the queue under storage pressure (it may still refuse).
      void navigator.storage?.persist?.().catch(() => undefined);
    })();
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).then(async (reg) => {
        if (navigator.onLine) (reg.active ?? reg.installing ?? reg.waiting)?.postMessage({ type: "warm" });
      }).catch(() => undefined);
    }
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Other tabs.
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const ch = new BroadcastChannel(CHANNEL);
    ch.onmessage = (e: MessageEvent<{ type: string; owner: string }>) => { if (e.data?.owner === key) void refresh(); };
    channel.current = ch;
    return () => { ch.close(); channel.current = null; };
  }, [key, refresh]);

  // Triggers: start, reconnect, tab shown again, a periodic retry while entries wait.
  const pending = pendingCount(items);
  const waiting = items.some((i) => i.state === "saved" || i.state === "waiting");
  useEffect(() => {
    if (!supported) return;
    const goOnline = () => { setUnreachable(false); setAnnouncement(t("announceOnline")); void syncNow(); };
    const goOffline = () => { setAnnouncement(t("announceOffline")); };
    const visible = () => { if (document.visibilityState === "visible" && navigator.onLine) void syncNow(); };
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [supported, syncNow, t]);

  useEffect(() => {
    if (!supported || !navigator.onLine) return;
    const id = window.setTimeout(() => void syncNow(), 0);
    return () => window.clearTimeout(id);
    // Only once per owner on start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supported, key]);

  useEffect(() => {
    if (!supported || !waiting) return;
    const id = window.setInterval(() => { if (navigator.onLine) void syncNow(); }, RETRY_MS);
    return () => window.clearInterval(id);
  }, [supported, waiting, syncNow]);

  const setOwnDevice = useCallback(async (v: boolean) => {
    const prev = await store.getMeta<DeviceMeta>(META.device);
    await store.putMeta(META.device, { ...(prev ?? { userId: owner.userId, orgId: owner.orgId, userName: names.user, orgName: names.org }), ownDevice: v, updatedAt: new Date().toISOString() });
    // Not an own device any more: the entry-form snapshot used without a connection is removed.
    if (!v) await store.deleteMeta(META.snapshot(key));
    setOwn(v);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, names.user, names.org]);

  // One hub per owner. Its first value matches what the server rendered, so hydration sees no change.
  const hub = useMemo(() => createHub({
    supported: false, online: true, owner, store, items: [], pending: 0, syncing: false, ownDevice: false, lastReport: null,
    setOwnDevice: async () => undefined, syncNow: async () => null, refresh: async () => undefined, changed: () => undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [key]);
  useEffect(() => {
    hub.publish({ supported, online, owner, store, items, pending, syncing, ownDevice, lastReport, setOwnDevice, syncNow, refresh, changed });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hub, supported, online, items, pending, syncing, ownDevice, lastReport, setOwnDevice, syncNow, refresh, changed]);

  return (
    <OfflineContext.Provider value={hub}>
      {children}
      <p role="status" aria-live="polite" className="sr-only" data-testid="offline-announcer">{announcement}</p>
    </OfflineContext.Provider>
  );
}

import type { OfflineStore } from "./store";
import { SENDABLE, ownerKey, type DuplicateMatch, type Owner, type QueueItem } from "./types";

/**
 * Sends queued entries (Package 5, ADR-0035, ADR-0041). One run sends items one at a time, oldest first:
 *   1. photos first, each with its own upload id (a repeat returns the same file);
 *   2. then the entry with its submission id (a repeat returns the same draft, also after a lost answer).
 * The office's answer decides the state. No answer (network) keeps the item and backs off; it is never dropped.
 * Only one tab runs at a time (Web Locks when the browser has them; the server's idempotency covers the rest).
 */

export type SendOutcome<T> = { kind: "ok"; data: T } | { kind: "error"; code: string; messageKey: string } | { kind: "network" };

export type EntryAnswer =
  | { status: "SYNCED"; id: string; voucherStatus: string; replay: boolean }
  | { status: "POSSIBLE_DUPLICATE"; matches: DuplicateMatch[] };

export type Transport = {
  uploadPhoto(input: { key: string; blob: Blob; name: string }): Promise<SendOutcome<{ id: string }>>;
  sendEntry(input: { clientKey: string; intent: string; payload: Record<string, unknown>; attachmentIds: string[]; owner: Owner; confirmDuplicate: boolean }): Promise<SendOutcome<EntryAnswer>>;
};

export type SyncReport = { sent: number; review: number; failed: number; offline: boolean; signin: boolean };

/** Back-off after a failed attempt: 5 s doubling to at most 5 minutes (technical retry timing, not a business rule). */
export function backoffMs(attempts: number): number {
  return Math.min(5_000 * 2 ** Math.max(0, attempts - 1), 5 * 60_000);
}

const nowIso = () => new Date().toISOString();
/** Answers that need the person in the app (sign in, change password, set up 2FA) before anything can be sent. */
const SIGN_IN = new Set(["UNAUTHENTICATED", "PASSWORD_CHANGE_REQUIRED", "MFA_SETUP_REQUIRED"]);

export async function syncOwner(store: OfflineStore, owner: Owner, transport: Transport, opts: { force?: boolean; now?: () => number } = {}): Promise<SyncReport> {
  const now = opts.now ?? Date.now;
  const report: SyncReport = { sent: 0, review: 0, failed: 0, offline: false, signin: false };
  const items = (await store.items(ownerKey(owner)))
    .filter((i) => SENDABLE.includes(i.state) && (opts.force || i.nextAttemptAt <= now()))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  for (const queued of items) {
    // Re-read: another tab or an edit may have changed it since the list was taken.
    let item = await store.item(queued.clientKey);
    if (!item || !SENDABLE.includes(item.state) || item.owner !== ownerKey(owner)) continue;
    const save = async (patch: Partial<QueueItem>) => {
      item = { ...item!, ...patch, updatedAt: nowIso() };
      await store.putItem(item);
    };
    const wait = async () => save({ state: "waiting", nextAttemptAt: now() + backoffMs(item!.attempts) });
    await save({ state: "syncing", attempts: item.attempts + 1 });

    // 1. Photos.
    const attachmentIds = [...item.attachmentIds];
    let stop: "network" | "signin" | "failed" | null = null;
    for (const p of await store.photos(item.clientKey)) {
      if (!item.photoKeys.includes(p.key)) continue;
      if (p.attachmentId) {
        attachmentIds.push(p.attachmentId);
        continue;
      }
      const r = await transport.uploadPhoto({ key: p.key, blob: p.blob, name: p.name });
      if (r.kind === "network") { stop = "network"; break; }
      if (r.kind === "error") {
        if (SIGN_IN.has(r.code)) { await save({ state: "signin" }); stop = "signin"; break; }
        if (r.code === "RATE_LIMITED") { stop = "network"; break; }
        await save({ state: "failed", error: { code: r.code, messageKey: r.messageKey } });
        stop = "failed";
        break;
      }
      await store.putPhoto({ ...p, attachmentId: r.data.id });
      attachmentIds.push(r.data.id);
    }
    if (stop === "network") { await wait(); report.offline = true; break; }
    if (stop === "signin") { report.signin = true; break; }
    if (stop === "failed") { report.failed += 1; continue; }

    // 2. The entry. From here an answer may be lost: the item is "uncertain" until the office answers.
    await save({ uncertain: true });
    const r = await transport.sendEntry({ clientKey: item.clientKey, intent: item.intent, payload: item.payload, attachmentIds, owner, confirmDuplicate: item.confirmDuplicate });
    if (r.kind === "network") { await wait(); report.offline = true; break; }
    if (r.kind === "error") {
      if (SIGN_IN.has(r.code)) { await save({ state: "signin" }); report.signin = true; break; }
      if (r.code === "RATE_LIMITED") { await wait(); break; }
      // A definite refusal: nothing was created under this id (a repeat of a created one would have been answered).
      await save({ state: "failed", uncertain: r.messageKey === "voucher_key_conflict" ? item.uncertain : false, error: { code: r.code, messageKey: r.messageKey } });
      report.failed += 1;
      continue;
    }
    if (r.data.status === "POSSIBLE_DUPLICATE") {
      await save({ state: "review", uncertain: false, matches: r.data.matches, error: null });
      report.review += 1;
      continue;
    }
    await save({ state: "synced", uncertain: false, voucherId: r.data.id, voucherStatus: r.data.voucherStatus, error: null, matches: null });
    // The office has the photos now; the device copy is no longer needed.
    for (const p of await store.photos(item.clientKey)) await store.deletePhoto(p.key);
    report.sent += 1;
  }
  return report;
}

/**
 * Runs `fn` in at most one tab at a time. Without Web Locks it simply runs (duplicate sends are still answered with
 * the same draft by the office).
 */
export async function exclusive<T>(name: string, fn: () => Promise<T>): Promise<T | null> {
  const locks = typeof navigator !== "undefined" ? (navigator as Navigator & { locks?: LockManager }).locks : undefined;
  if (!locks) return fn();
  return locks.request(name, { ifAvailable: true }, async (lock) => (lock ? fn() : null));
}

/** An item left "syncing" by a closed tab or a crash is sent again (same id) at the next run. */
export async function recoverInterrupted(store: OfflineStore, owner: Owner): Promise<void> {
  for (const i of await store.items(ownerKey(owner))) if (i.state === "syncing") await store.putItem({ ...i, state: "waiting", nextAttemptAt: 0 });
}

import { META, type OfflineStore } from "./store";
import { SENDABLE, canEdit, isUnsent, ownerKey, type FormDraft, type Owner, type PhotoRecord, type QueueDisplay, type QueueIntent, type QueueItem } from "./types";

/** Queue operations (Package 5, ADR-0041). Every read and write is scoped to one owner (user + organization). */

export type NewEntry = {
  clientKey: string;
  intent: QueueIntent;
  payload: Record<string, unknown>;
  display: QueueDisplay;
  attachmentIds?: string[];
  photos?: { key: string; blob: Blob; name: string }[];
  /** Saved after an online attempt that got no answer: the office may already have it (no edits, ADR-0041). */
  uncertain?: boolean;
};

const nowIso = () => new Date().toISOString();

/**
 * Saves (or, for an item that may be edited, replaces) an entry on this device. The photos are written first so that a
 * full device never leaves an entry without its bill; a failure is thrown to the form, which keeps what was typed.
 */
export async function enqueue(store: OfflineStore, owner: Owner, entry: NewEntry): Promise<QueueItem> {
  const key = ownerKey(owner);
  const prior = await store.item(entry.clientKey);
  if (prior && !(prior.owner === key && ((prior.state === "saved" && !prior.uncertain) || canEdit(prior)))) throw new Error("offline_not_editable");
  const keptPhotos = new Set((entry.photos ?? []).map((p) => p.key));
  for (const p of entry.photos ?? []) {
    const existing = (await store.photos(entry.clientKey)).find((x) => x.key === p.key);
    if (!existing) await store.putPhoto({ key: p.key, owner: key, itemKey: entry.clientKey, blob: p.blob, name: p.name, attachmentId: null, createdAt: nowIso() });
  }
  // Photos removed while editing are dropped from the device.
  for (const old of await store.photos(entry.clientKey)) if (!keptPhotos.has(old.key)) await store.deletePhoto(old.key);
  const item: QueueItem = {
    clientKey: entry.clientKey, owner: key, userId: owner.userId, orgId: owner.orgId, intent: entry.intent, payload: entry.payload,
    photoKeys: [...keptPhotos], attachmentIds: entry.attachmentIds ?? [], display: entry.display,
    createdAt: prior?.createdAt ?? nowIso(), updatedAt: nowIso(), attempts: 0, state: "saved", uncertain: entry.uncertain ?? false,
    confirmDuplicate: false, nextAttemptAt: 0, error: null, matches: null, voucherId: null, voucherStatus: null,
  };
  await store.putItem(item);
  return item;
}

export async function listItems(store: OfflineStore, owner: Owner): Promise<QueueItem[]> {
  return (await store.items(ownerKey(owner))).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function pendingCount(items: QueueItem[]): number {
  return items.filter(isUnsent).length;
}

/** "Save anyway" after the office found a similar entry: the next send skips that check, same id. */
export async function confirmDuplicate(store: OfflineStore, owner: Owner, clientKey: string) {
  const i = await store.item(clientKey);
  if (!i || i.owner !== ownerKey(owner) || i.state !== "review") return;
  await store.putItem({ ...i, state: "saved", confirmDuplicate: true, matches: null, nextAttemptAt: 0, updatedAt: nowIso() });
}

/** "Try again" for an item waiting on the network or a sign-in: send it at the next run. */
export async function retryNow(store: OfflineStore, owner: Owner) {
  for (const i of await store.items(ownerKey(owner))) if (SENDABLE.includes(i.state)) await store.putItem({ ...i, nextAttemptAt: 0 });
}

/** Deletes an entry and its photos from this device (the person confirmed; an uncertain one was warned about). */
export async function removeItem(store: OfflineStore, owner: Owner, clientKey: string) {
  const i = await store.item(clientKey);
  if (!i || i.owner !== ownerKey(owner)) return;
  for (const p of await store.photos(clientKey)) await store.deletePhoto(p.key);
  await store.deleteItem(clientKey);
}

/** Everything this person keeps on the device, in every organization (sign-out ends the session for all of them). */
export async function userItems(store: OfflineStore, userId: string): Promise<QueueItem[]> {
  return (await store.allItems()).filter((i) => i.userId === userId);
}

/**
 * Sign-out. Sent history, the form snapshot, the unsaved form and the device marker are always removed. Unsent entries
 * are removed only when the person chose "delete and sign out" (`discardUnsent`); otherwise the caller must not sign out.
 */
export async function clearOnSignOut(store: OfflineStore, owner: Owner, opts: { discardUnsent: boolean }) {
  const items = await userItems(store, owner.userId);
  if (!opts.discardUnsent && items.some(isUnsent)) throw new Error("offline_unsent");
  for (const i of items) await removeItem(store, { userId: i.userId, orgId: i.orgId }, i.clientKey);
  for (const orgId of new Set([owner.orgId, ...items.map((i) => i.orgId)])) {
    const key = ownerKey({ userId: owner.userId, orgId });
    const form = await store.getMeta<FormDraft>(META.form(key));
    if (form) for (const p of await store.photos(form.clientKey)) await store.deletePhoto(p.key);
    await store.deleteMeta(META.snapshot(key));
    await store.deleteMeta(META.form(key));
  }
  const device = await store.getMeta<{ userId: string; orgId: string }>(META.device);
  if (device && device.userId === owner.userId) await store.deleteMeta(META.device);
}

/** Photos of an unsaved form, kept so that a reload or a closed browser does not lose them. */
export async function formPhotos(store: OfflineStore, clientKey: string): Promise<PhotoRecord[]> {
  return store.photos(clientKey);
}

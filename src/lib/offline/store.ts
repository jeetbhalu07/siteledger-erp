import type { DeviceMeta, FormDraft, FormSnapshot, PhotoRecord, QueueItem } from "./types";

/**
 * Storage behind the offline queue. The browser uses IndexedDB (`idbStore`); unit tests use `memoryStore`.
 * IndexedDB is not encrypted by the app and its per-user separation is not a security boundary (ADR-0041).
 */
export interface OfflineStore {
  items(owner: string): Promise<QueueItem[]>;
  allItems(): Promise<QueueItem[]>;
  item(clientKey: string): Promise<QueueItem | null>;
  putItem(item: QueueItem): Promise<void>;
  deleteItem(clientKey: string): Promise<void>;
  photos(itemKey: string): Promise<PhotoRecord[]>;
  putPhoto(photo: PhotoRecord): Promise<void>;
  deletePhoto(key: string): Promise<void>;
  getMeta<T = DeviceMeta | FormDraft | FormSnapshot>(key: string): Promise<T | null>;
  putMeta(key: string, value: unknown): Promise<void>;
  deleteMeta(key: string): Promise<void>;
}

export const META = {
  device: "device",
  snapshot: (owner: string) => `snapshot:${owner}`,
  form: (owner: string) => `form:${owner}`,
} as const;

const DB_NAME = "siteledger-offline";
const DB_VERSION = 1;

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new DOMException("aborted", "AbortError"));
  });
}

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      const items = db.createObjectStore("items", { keyPath: "clientKey" });
      items.createIndex("owner", "owner");
      const photos = db.createObjectStore("photos", { keyPath: "key" });
      photos.createIndex("itemKey", "itemKey");
      db.createObjectStore("meta");
    };
    r.onsuccess = () => {
      r.result.onversionchange = () => {
        r.result.close();
        opening = null;
      };
      resolve(r.result);
    };
    r.onerror = () => {
      opening = null;
      reject(r.error);
    };
  });
  return opening;
}

async function run<T>(stores: string[], mode: IDBTransactionMode, fn: (tx: IDBTransaction) => Promise<T> | T): Promise<T> {
  const db = await open();
  const tx = db.transaction(stores, mode);
  const result = await fn(tx);
  await done(tx);
  return result;
}

export const idbStore: OfflineStore = {
  items: (owner) => run(["items"], "readonly", (tx) => req(tx.objectStore("items").index("owner").getAll(owner)) as Promise<QueueItem[]>),
  allItems: () => run(["items"], "readonly", (tx) => req(tx.objectStore("items").getAll()) as Promise<QueueItem[]>),
  item: async (k) => ((await run(["items"], "readonly", (tx) => req(tx.objectStore("items").get(k)))) as QueueItem | undefined) ?? null,
  putItem: (item) => run(["items"], "readwrite", (tx) => { tx.objectStore("items").put(item); }),
  deleteItem: (k) => run(["items"], "readwrite", (tx) => { tx.objectStore("items").delete(k); }),
  photos: (itemKey) => run(["photos"], "readonly", (tx) => req(tx.objectStore("photos").index("itemKey").getAll(itemKey)) as Promise<PhotoRecord[]>),
  putPhoto: (p) => run(["photos"], "readwrite", (tx) => { tx.objectStore("photos").put(p); }),
  deletePhoto: (k) => run(["photos"], "readwrite", (tx) => { tx.objectStore("photos").delete(k); }),
  getMeta: async <T,>(k: string) => ((await run(["meta"], "readonly", (tx) => req(tx.objectStore("meta").get(k)))) as T | undefined) ?? null,
  putMeta: (k, v) => run(["meta"], "readwrite", (tx) => { tx.objectStore("meta").put(v, k); }),
  deleteMeta: (k) => run(["meta"], "readwrite", (tx) => { tx.objectStore("meta").delete(k); }),
};

export function memoryStore(): OfflineStore {
  const items = new Map<string, QueueItem>();
  const photos = new Map<string, PhotoRecord>();
  const meta = new Map<string, unknown>();
  const clone = <T,>(x: T): T => structuredClone(x);
  return {
    items: async (owner) => [...items.values()].filter((i) => i.owner === owner).map(clone),
    allItems: async () => [...items.values()].map(clone),
    item: async (k) => (items.has(k) ? clone(items.get(k)!) : null),
    putItem: async (i) => { items.set(i.clientKey, clone(i)); },
    deleteItem: async (k) => { items.delete(k); },
    photos: async (itemKey) => [...photos.values()].filter((p) => p.itemKey === itemKey),
    putPhoto: async (p) => { photos.set(p.key, p); },
    deletePhoto: async (k) => { photos.delete(k); },
    getMeta: async <T,>(k: string) => (meta.has(k) ? (clone(meta.get(k)) as T) : null),
    putMeta: async (k, v) => { meta.set(k, clone(v)); },
    deleteMeta: async (k) => { meta.delete(k); },
  };
}

export function offlineSupported(): boolean {
  return typeof window !== "undefined" && "indexedDB" in window && typeof indexedDB !== "undefined";
}

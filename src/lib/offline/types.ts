/**
 * Offline entry queue (Package 5, ADR-0035, ADR-0041): the shapes kept in the browser.
 * Nothing here is a credential: no password, code, cookie or token is ever stored.
 */

export type Owner = { userId: string; orgId: string };
export const ownerKey = (o: Owner) => `${o.orgId}:${o.userId}`;

export type QueueIntent = "MONEY_IN" | "MONEY_OUT" | "TRANSFER";

/**
 * saved     — kept on this device, not yet tried
 * waiting   — waiting for a connection (or a retry after a failed attempt)
 * syncing   — being sent now
 * synced    — the office has it as a draft
 * review    — the office found a similar entry; the person decides
 * failed    — the office refused it, with a reason; the person fixes or deletes it
 * signin    — the person must sign in again before it can be sent
 */
export type QueueState = "saved" | "waiting" | "syncing" | "synced" | "review" | "failed" | "signin";

export type QueueError = { code: string; messageKey: string };
export type DuplicateMatch = { id: string; status: string; createdAt: string };

/** Labels for showing the item without a connection (names only; no balances). */
export type QueueDisplay = { amount: string; date: string; category?: string | null; site?: string | null; party?: string | null; account?: string | null; note?: string | null };

export type QueueItem = {
  clientKey: string;
  owner: string;
  userId: string;
  orgId: string;
  intent: QueueIntent;
  payload: Record<string, unknown>;
  /** Photos kept on this device for this entry (keys into the photo store). */
  photoKeys: string[];
  /** Photos already uploaded before the entry was queued (online first, then the connection dropped). */
  attachmentIds: string[];
  display: QueueDisplay;
  createdAt: string;
  updatedAt: string;
  attempts: number;
  state: QueueState;
  /**
   * A request may have reached the office without an answer. The item can then only be sent again (same id, so no
   * duplicate) or deleted with a warning, never edited: the office may already have it as it is.
   */
  uncertain: boolean;
  confirmDuplicate: boolean;
  nextAttemptAt: number;
  error?: QueueError | null;
  matches?: DuplicateMatch[] | null;
  voucherId?: string | null;
  voucherStatus?: string | null;
};

export type PhotoRecord = {
  /** Also the upload id: a repeated upload returns the same file. */
  key: string;
  owner: string;
  itemKey: string;
  blob: Blob;
  name: string;
  attachmentId?: string | null;
  createdAt: string;
};

/** What the office needs to show an entry form with no connection. Ids and names only; only on an own device. */
export type FormSnapshot = { owner: string; savedAt: string; data: unknown };

export type DeviceMeta = { userId: string; orgId: string; userName: string; orgName: string; ownDevice: boolean; updatedAt: string };

export type FormDraft = { owner: string; clientKey: string; kind: string; values: Record<string, unknown>; attachmentIds: string[]; savedAt: string; editing?: boolean };

/** States from which the queue still sends; an item in any of them is "unsent". */
export const SENDABLE: readonly QueueState[] = ["saved", "waiting", "syncing", "signin"];
export const UNSENT: readonly QueueState[] = ["saved", "waiting", "syncing", "signin", "review", "failed"];
export const isUnsent = (i: Pick<QueueItem, "state">) => UNSENT.includes(i.state);

/** The office refused this exact content, and no entry exists under its id: it may be changed and sent again. */
export const canEdit = (i: QueueItem) => (i.state === "failed" || i.state === "review") && !i.uncertain && i.error?.messageKey !== "voucher_key_conflict";

/**
 * Phase 2 Package 5 (P2-M10, ADR-0035, ADR-0041): the browser queue and the sync engine, with an in-memory store and a
 * fake office. SYNTHETIC ids and amounts only.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { META, memoryStore } from "@/lib/offline/store";
import { clearOnSignOut, confirmDuplicate, enqueue, listItems, pendingCount, removeItem, retryNow } from "@/lib/offline/queue";
import { backoffMs, recoverInterrupted, syncOwner, type EntryAnswer, type SendOutcome, type Transport } from "@/lib/offline/sync";
import { canEdit, ownerKey, type QueueItem } from "@/lib/offline/types";
import { snapshotOf, istToday } from "@/lib/offline/snapshot";
import { submissionFingerprint } from "@/modules/offline/fingerprint";
import type { QuickEntryData } from "@/features/accounting/quick";

const me = { userId: randomUUID(), orgId: randomUUID() };
const otherOrg = { userId: me.userId, orgId: randomUUID() };
const someoneElse = { userId: randomUUID(), orgId: me.orgId };
const entry = (over: Partial<Parameters<typeof enqueue>[2]> = {}) => ({
  clientKey: randomUUID(), intent: "MONEY_OUT" as const,
  payload: { voucherDate: "2026-12-05", amount: "1500.00", categoryId: randomUUID(), paymentMode: "CASH" },
  display: { amount: "1500.00", date: "2026-12-05", category: "Synthetic material" }, ...over,
});

/**
 * A fake office that keeps drafts by submission id (like the server: a repeat returns the same draft). `drop` makes it
 * create the draft but lose the answer, as a dropped mobile connection does.
 */
function fakeOffice() {
  const drafts = new Map<string, string>();
  const uploads = new Map<string, string>();
  const calls = { entries: 0, uploads: 0 };
  const mode = { offline: false, drop: false, answer: null as SendOutcome<EntryAnswer> | null, uploadError: null as SendOutcome<{ id: string }> | null };
  const transport: Transport = {
    async uploadPhoto({ key }) {
      calls.uploads += 1;
      if (mode.offline) return { kind: "network" };
      if (mode.uploadError) return mode.uploadError;
      if (!uploads.has(key)) uploads.set(key, randomUUID());
      return { kind: "ok", data: { id: uploads.get(key)! } };
    },
    async sendEntry({ clientKey }) {
      calls.entries += 1;
      if (mode.offline) return { kind: "network" };
      if (mode.answer) return mode.answer;
      const replay = drafts.has(clientKey);
      if (!replay) drafts.set(clientKey, randomUUID());
      if (mode.drop) return { kind: "network" };
      return { kind: "ok", data: { status: "SYNCED", id: drafts.get(clientKey)!, voucherStatus: "DRAFT", replay } };
    },
  };
  return { transport, drafts, uploads, calls, mode };
}

describe("offline queue (device side)", () => {
  it("keeps each person's and organization's entries apart", async () => {
    const store = memoryStore();
    await enqueue(store, me, entry());
    await enqueue(store, otherOrg, entry());
    await enqueue(store, someoneElse, entry());
    expect(await listItems(store, me)).toHaveLength(1);
    expect(await listItems(store, otherOrg)).toHaveLength(1);
    expect((await listItems(store, me))[0]!.owner).toBe(ownerKey(me));
    // Removing through another owner does nothing.
    const mine = (await listItems(store, me))[0]!;
    await removeItem(store, someoneElse, mine.clientKey);
    expect(await listItems(store, me)).toHaveLength(1);
  });

  it("stores no credentials: only the entry, its labels and ids", async () => {
    const store = memoryStore();
    const item = await enqueue(store, me, entry());
    expect(Object.keys(item).sort()).toEqual(["attachmentIds", "attempts", "clientKey", "confirmDuplicate", "createdAt", "display", "error", "intent", "matches", "nextAttemptAt", "orgId", "owner", "payload", "photoKeys", "state", "uncertain", "updatedAt", "userId", "voucherId", "voucherStatus"]);
    expect(JSON.stringify(item)).not.toMatch(/password|token|cookie|secret|totp/iu);
  });

  it("a saved entry can be changed until it is tried; after a definite refusal again; never while the outcome is unknown", async () => {
    const store = memoryStore();
    const e = entry();
    await enqueue(store, me, e);
    await enqueue(store, me, { ...e, payload: { ...e.payload, amount: "1600.00" } });
    expect((await store.item(e.clientKey))!.payload.amount).toBe("1600.00");
    await store.putItem({ ...(await store.item(e.clientKey))!, state: "waiting", uncertain: true });
    await expect(enqueue(store, me, e)).rejects.toThrow("offline_not_editable");
    const refused: QueueItem = { ...(await store.item(e.clientKey))!, state: "failed", uncertain: false, error: { code: "VALIDATION", messageKey: "errors.required" } };
    expect(canEdit(refused)).toBe(true);
    expect(canEdit({ ...refused, uncertain: true })).toBe(false);
    expect(canEdit({ ...refused, error: { code: "CONFLICT", messageKey: "voucher_key_conflict" } })).toBe(false);
    expect(canEdit({ ...refused, state: "synced" })).toBe(false);
    // Another person can never overwrite it.
    await store.putItem(refused);
    await expect(enqueue(store, someoneElse, e)).rejects.toThrow("offline_not_editable");
  });

  it("an entry saved after an online try without an answer is marked uncertain", async () => {
    const store = memoryStore();
    const item = await enqueue(store, me, { ...entry(), uncertain: true });
    expect(item.uncertain).toBe(true);
    expect(canEdit({ ...item, state: "failed" })).toBe(false);
  });

  it("sign-out never silently loses unsent entries, and clears everything of this person when allowed", async () => {
    const store = memoryStore();
    const e = entry({ photos: [{ key: randomUUID(), blob: new Blob(["x"], { type: "image/jpeg" }), name: "bill.jpg" }] });
    await enqueue(store, me, e);
    await enqueue(store, otherOrg, entry());
    await enqueue(store, someoneElse, entry());
    await store.putMeta(META.device, { userId: me.userId, orgId: me.orgId, userName: "Synthetic", orgName: "Synthetic", ownDevice: true, updatedAt: "" });
    await store.putMeta(META.snapshot(ownerKey(me)), { owner: ownerKey(me), savedAt: "", data: {} });
    const formKey = randomUUID();
    await store.putMeta(META.form(ownerKey(me)), { owner: ownerKey(me), clientKey: formKey, kind: "OUT", values: {}, attachmentIds: [], savedAt: "" });
    await store.putPhoto({ key: randomUUID(), owner: ownerKey(me), itemKey: formKey, blob: new Blob(["y"]), name: "draft.jpg", createdAt: "" });

    await expect(clearOnSignOut(store, me, { discardUnsent: false })).rejects.toThrow("offline_unsent");
    expect(await listItems(store, me)).toHaveLength(1);

    await clearOnSignOut(store, me, { discardUnsent: true });
    expect(await listItems(store, me)).toHaveLength(0);
    expect(await listItems(store, otherOrg)).toHaveLength(0);
    expect(await store.photos(e.clientKey)).toHaveLength(0);
    expect(await store.photos(formKey)).toHaveLength(0);
    expect(await store.getMeta(META.device)).toBeNull();
    expect(await store.getMeta(META.snapshot(ownerKey(me)))).toBeNull();
    expect(await store.getMeta(META.form(ownerKey(me)))).toBeNull();
    // Someone else's entries on the same phone are not touched.
    expect(await listItems(store, someoneElse)).toHaveLength(1);
  });

  it("sign-out with everything sent clears the sent history without asking", async () => {
    const store = memoryStore();
    const item = await enqueue(store, me, entry());
    await store.putItem({ ...item, state: "synced" });
    expect(pendingCount(await listItems(store, me))).toBe(0);
    await clearOnSignOut(store, me, { discardUnsent: false });
    expect(await listItems(store, me)).toHaveLength(0);
  });
});

describe("sync engine (exactly once, never dropped)", () => {
  it("sends oldest first, once, and keeps the office's draft id", async () => {
    const store = memoryStore();
    const office = fakeOffice();
    const a = await enqueue(store, me, entry());
    const b = await enqueue(store, me, entry());
    const report = await syncOwner(store, me, office.transport);
    expect(report).toMatchObject({ sent: 2, offline: false });
    const items = await listItems(store, me);
    expect(items.map((i) => i.state)).toEqual(["synced", "synced"]);
    expect(items.find((i) => i.clientKey === a.clientKey)!.voucherId).toBe(office.drafts.get(a.clientKey));
    expect(office.drafts.size).toBe(2);
    // A second run sends nothing.
    await syncOwner(store, me, office.transport, { force: true });
    expect(office.calls.entries).toBe(2);
    expect(b.state).toBe("saved");
  });

  it("no connection keeps the entry, backs off, and sends it later", async () => {
    const store = memoryStore();
    const office = fakeOffice();
    const a = await enqueue(store, me, entry());
    office.mode.offline = true;
    let now = 1_000_000;
    const report = await syncOwner(store, me, office.transport, { now: () => now });
    expect(report.offline).toBe(true);
    const waiting = (await store.item(a.clientKey))!;
    expect(waiting).toMatchObject({ state: "waiting", uncertain: true, attempts: 1 });
    expect(waiting.nextAttemptAt).toBe(now + backoffMs(1));
    // Not yet due: nothing is sent.
    office.mode.offline = false;
    await syncOwner(store, me, office.transport, { now: () => now });
    expect(office.drafts.size).toBe(0);
    now += backoffMs(1);
    await syncOwner(store, me, office.transport, { now: () => now });
    expect((await store.item(a.clientKey))!.state).toBe("synced");
    expect(office.drafts.size).toBe(1);
  });

  it("a lost answer, a repeated sync and a crash mid-sync still make exactly one draft", async () => {
    const store = memoryStore();
    const office = fakeOffice();
    const a = await enqueue(store, me, entry());
    // 1. The office creates the draft but the answer is lost.
    office.mode.drop = true;
    await syncOwner(store, me, office.transport, { force: true });
    expect((await store.item(a.clientKey))!).toMatchObject({ state: "waiting", uncertain: true });
    expect(office.drafts.size).toBe(1);
    // 2. The tab closes while sending (crash): the item is left "syncing".
    await store.putItem({ ...(await store.item(a.clientKey))!, state: "syncing" });
    await recoverInterrupted(store, me);
    expect((await store.item(a.clientKey))!.state).toBe("waiting");
    // 3. Sent again, twice: same draft.
    office.mode.drop = false;
    await syncOwner(store, me, office.transport, { force: true });
    await syncOwner(store, me, office.transport, { force: true });
    expect(office.drafts.size).toBe(1);
    expect((await store.item(a.clientKey))!).toMatchObject({ state: "synced", uncertain: false, voucherId: office.drafts.get(a.clientKey) });
  });

  it("an expired session pauses everything as 'sign in needed' and keeps the entries", async () => {
    const store = memoryStore();
    const office = fakeOffice();
    const a = await enqueue(store, me, entry());
    const b = await enqueue(store, me, entry());
    office.mode.answer = { kind: "error", code: "UNAUTHENTICATED", messageKey: "UNAUTHENTICATED" };
    const report = await syncOwner(store, me, office.transport, { force: true });
    expect(report.signin).toBe(true);
    expect((await store.item(a.clientKey))!.state).toBe("signin");
    expect((await store.item(b.clientKey))!.state).toBe("saved");
    office.mode.answer = null;
    await retryNow(store, me);
    await syncOwner(store, me, office.transport);
    expect((await listItems(store, me)).every((i) => i.state === "synced")).toBe(true);
  });

  it("a refusal moves the entry to 'needs attention' with the reason; the next entries still go", async () => {
    const store = memoryStore();
    const office = fakeOffice();
    const a = await enqueue(store, me, entry());
    const b = await enqueue(store, me, entry());
    let first = true;
    const base = office.transport.sendEntry;
    office.transport.sendEntry = async (input) => {
      if (first) { first = false; return { kind: "error", code: "CONFLICT", messageKey: "ledger_period_locked" }; }
      return base(input);
    };
    const report = await syncOwner(store, me, office.transport, { force: true });
    expect(report).toMatchObject({ failed: 1, sent: 1 });
    const refused = (await store.item(a.clientKey))!;
    expect(refused).toMatchObject({ state: "failed", uncertain: false, error: { messageKey: "ledger_period_locked" } });
    expect(refused.payload.voucherDate).toBe("2026-12-05");
    expect(canEdit(refused)).toBe(true);
    expect((await store.item(b.clientKey))!.state).toBe("synced");
  });

  it("a possible duplicate waits for the person; 'save anyway' sends it with the same id", async () => {
    const store = memoryStore();
    const office = fakeOffice();
    const a = await enqueue(store, me, entry());
    office.mode.answer = { kind: "ok", data: { status: "POSSIBLE_DUPLICATE", matches: [{ id: randomUUID(), status: "POSTED", createdAt: "2026-12-05T05:00:00.000Z" }] } };
    await syncOwner(store, me, office.transport, { force: true });
    expect((await store.item(a.clientKey))!).toMatchObject({ state: "review", uncertain: false });
    office.mode.answer = null;
    // Not sent again on its own.
    await syncOwner(store, me, office.transport, { force: true });
    expect(office.drafts.size).toBe(0);
    let sawConfirm = false;
    const base = office.transport.sendEntry;
    office.transport.sendEntry = async (input) => { sawConfirm = input.confirmDuplicate; return base(input); };
    await confirmDuplicate(store, me, a.clientKey);
    await syncOwner(store, me, office.transport);
    expect(sawConfirm).toBe(true);
    expect((await store.item(a.clientKey))!.state).toBe("synced");
  });

  it("photos go first with their own upload id: retried uploads reuse the same file and the entry waits for them", async () => {
    const store = memoryStore();
    const office = fakeOffice();
    const photo = { key: randomUUID(), blob: new Blob(["jpeg"], { type: "image/jpeg" }), name: "bill.jpg" };
    const a = await enqueue(store, me, entry({ photos: [photo], attachmentIds: [] }));
    office.mode.uploadError = { kind: "network" };
    await syncOwner(store, me, office.transport, { force: true });
    expect(office.calls.entries).toBe(0);
    expect((await store.item(a.clientKey))!.state).toBe("waiting");
    office.mode.uploadError = null;
    const seen: string[][] = [];
    const base = office.transport.sendEntry;
    office.mode.drop = true;
    office.transport.sendEntry = async (input) => { seen.push(input.attachmentIds); return base(input); };
    await syncOwner(store, me, office.transport, { force: true });
    office.mode.drop = false;
    await syncOwner(store, me, office.transport, { force: true });
    expect(office.uploads.size).toBe(1);
    expect(seen).toHaveLength(2);
    expect(seen[0]).toEqual([office.uploads.get(photo.key)]);
    expect(seen[1]).toEqual(seen[0]);
    expect((await store.item(a.clientKey))!.state).toBe("synced");
    // The device copy of the photo is removed once the office has it.
    expect(await store.photos(a.clientKey)).toHaveLength(0);
  });

  it("a refused photo stops its entry with the reason (an entry is not sent without its bills)", async () => {
    const store = memoryStore();
    const office = fakeOffice();
    const a = await enqueue(store, me, entry({ photos: [{ key: randomUUID(), blob: new Blob(["x"]), name: "bill.jpg" }] }));
    office.mode.uploadError = { kind: "error", code: "VALIDATION", messageKey: "files.badType" };
    await syncOwner(store, me, office.transport, { force: true });
    expect((await store.item(a.clientKey))!).toMatchObject({ state: "failed", error: { messageKey: "files.badType" } });
    expect(office.calls.entries).toBe(0);
  });

  it("only this owner's entries are sent", async () => {
    const store = memoryStore();
    const office = fakeOffice();
    await enqueue(store, otherOrg, entry());
    await enqueue(store, someoneElse, entry());
    const mine = await enqueue(store, me, entry());
    await syncOwner(store, me, office.transport, { force: true });
    expect([...office.drafts.keys()]).toEqual([mine.clientKey]);
  });

  it("back-off doubles from 5 seconds and stops at 5 minutes", () => {
    expect([1, 2, 3, 10, 20].map(backoffMs)).toEqual([5_000, 10_000, 20_000, 300_000, 300_000]);
  });
});

describe("submission fingerprint and form snapshot", () => {
  it("the fingerprint ignores key order and repeated photo ids, and changes with any detail", () => {
    const p = { amount: "10.00", voucherDate: "2026-12-05", siteId: "s" };
    const f = submissionFingerprint({ intent: "MONEY_OUT", payload: p, attachmentIds: ["b", "a"] });
    expect(submissionFingerprint({ intent: "MONEY_OUT", payload: { siteId: "s", voucherDate: "2026-12-05", amount: "10.00" }, attachmentIds: ["a", "b", "a"] })).toBe(f);
    expect(submissionFingerprint({ intent: "MONEY_OUT", payload: { ...p, amount: "10.01" }, attachmentIds: ["a", "b"] })).not.toBe(f);
    expect(submissionFingerprint({ intent: "MONEY_IN", payload: p, attachmentIds: ["a", "b"] })).not.toBe(f);
    expect(submissionFingerprint({ intent: "MONEY_OUT", payload: p, attachmentIds: ["a"] })).not.toBe(f);
  });

  it("the offline form snapshot holds choices only: no recent entries, amounts, approval rules or recording rights", () => {
    const data = {
      today: "2026-12-05", activated: true, needsApproval: true, approvalHints: { byPolicy: true, rules: [{ id: "r", minAmount: "50000.00" }] },
      canPost: true, canAttach: true, canFinish: true, canManageCategories: true, canAddParty: true, transferEnabled: true,
      money: [{ id: "m", code: "1101", name: "Cash", nameGu: "", kind: "cash", held: false }], transferPrefill: { fromAccountId: "m", toAccountId: null },
      defaults: { siteId: "", cash: "m", bank: null }, sites: [], categories: [], chips: 8, parties: [],
      recent: [{ id: "v", amount: "999.00" }], repeat: { id: "v", intent: "MONEY_OUT", payload: { amount: "999.00" } },
    } as unknown as QuickEntryData;
    const s = snapshotOf(data);
    expect(s.recent).toEqual([]);
    expect(s.repeat).toBeNull();
    expect(s.approvalHints.rules).toEqual([]);
    expect(s).toMatchObject({ canFinish: false, canPost: false, needsApproval: false, today: "" });
    expect(JSON.stringify(s)).not.toContain("999.00");
    expect(JSON.stringify(s)).not.toContain("50000.00");
  });

  it("today is the date in India", () => {
    expect(istToday(new Date("2026-12-10T19:00:00Z"))).toBe("2026-12-11");
    expect(istToday(new Date("2026-12-10T18:00:00Z"))).toBe("2026-12-10");
  });
});

describe("service worker caches no signed-in data", () => {
  const sw = readFileSync("public/sw.js", "utf8");
  it("caches only the public offline page (fetched without cookies) and static files", () => {
    expect(sw).toContain('credentials: "omit"');
    expect(sw).toMatch(/\/_next\/static\//u);
    // No cache.put / cache.add of anything other than the offline page and its static files.
    const puts = [...sw.matchAll(/cache\.(put|add|addAll)\(([^,]+),/gu)].map((m) => m[2]!.trim());
    expect(puts.sort()).toEqual(["href", "offlinePath(l)"]);
  });
  it("never answers API, server action or RSC requests from a cache, and uses no background sync", () => {
    expect(sw).not.toMatch(/addEventListener\("sync"/u);
    expect(sw).not.toMatch(/periodicsync/iu);
    expect(sw).toContain('if (req.method !== "GET") return;');
    expect(sw).toContain('req.mode === "navigate"');
  });
});

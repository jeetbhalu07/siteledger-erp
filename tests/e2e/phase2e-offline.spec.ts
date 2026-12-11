/**
 * Phase 2 Package 5 journeys (P2-M10, ADR-0035, ADR-0041) on the SYNTHETIC "Demo Builders (test)" organization:
 * a supervisor's phone loses its connection, entries are saved on the phone (with a bill photo), survive a reload, and
 * reach the office exactly once as drafts — also when an answer is lost mid-sync, when the session expires, when
 * another person signs in on the same browser, and when the app is opened with no connection at all. Sign-out never
 * drops unsent entries silently. Browser emulation (Chrome) only: this is not real-device acceptance (C-7).
 * Amounts are synthetic test data. Screenshots go to docs/screenshots/phase-2/.
 */
import { mkdirSync } from "node:fs";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { creds, signIn } from "./helpers";
import { BASE_JPEG } from "../support/images";

const OUT = "docs/screenshots/phase-2";
const BANNED = /\b(debit|credit|journal|ledger|voucher|Dr|Cr)\b/iu;
const BANNED_GU = /ડેબિટ|ક્રેડિટ|જર્નલ|લેજર|વાઉચર|ખાતાવહી/u;
const SITE = "Synthetic Quick Site";
test.describe.configure({ mode: "serial" });
test.setTimeout(300_000);

async function shot(page: Page, name: string, opts: { h1?: boolean } = {}) {
  await page.waitForLoadState("domcontentloaded");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `horizontal overflow on ${name}`).toBeLessThanOrEqual(1);
  if (opts.h1 !== false) await expect(page.locator("h1").filter({ visible: true })).toHaveCount(1);
  await page.screenshot({ path: `${OUT}/${name}.jpg`, type: "jpeg", quality: 70, fullPage: true });
}

async function selectByText(page: Page, label: string, text: string) {
  const sel = page.getByLabel(label, { exact: true }).filter({ visible: true });
  const value = await sel.locator("option", { hasText: text }).first().getAttribute("value");
  await sel.selectOption(value!);
}

type State = Awaited<ReturnType<BrowserContext["storageState"]>>;
/**
 * The supervisor's signed-in session from the first journey, reused where a fresh sign-in is not the point (sign-in is
 * rate-limited per email: 10 per 15 minutes; that limit is not weakened for tests).
 */
let supervisorState: State | undefined;

async function phone(browser: import("@playwright/test").Browser, opts: { serviceWorkers?: "allow" | "block"; colorScheme?: "light" | "dark"; state?: State } = {}) {
  return browser.newContext({ viewport: { width: 360, height: 780 }, serviceWorkers: opts.serviceWorkers ?? "allow", colorScheme: opts.colorScheme ?? "light", storageState: opts.state });
}

/** A page signed in with the saved supervisor session. */
async function signedIn(ctx: BrowserContext) {
  const page = await ctx.newPage();
  await page.goto("/en");
  await expect(page.getByRole("heading", { name: /Welcome/u })).toBeVisible();
  return page;
}

async function supervisor(ctx: BrowserContext, who: "supervisor" | "otherSupervisor" = "supervisor") {
  const s = creds().demo[who];
  const page = await ctx.newPage();
  await signIn(page, s.email, s.password);
  await expect(page.getByRole("heading", { name: /Welcome/u })).toBeVisible();
  return page;
}

/** Fills the quick-entry form (money paid, Material, the synthetic site). */
async function fillEntry(page: Page, amount: string, note: string) {
  await page.getByLabel("Amount").filter({ visible: true }).fill(amount);
  await page.getByRole("button", { name: "Material", exact: true }).click();
  await selectByText(page, "Site", SITE);
  await page.getByLabel("Note").filter({ visible: true }).fill(note);
}

/** Items of the queue, read straight from this browser's IndexedDB (what is actually stored on the device). */
async function deviceItems(page: Page): Promise<{ clientKey: string; state: string; userId: string; amount: string; uncertain: boolean }[]> {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const r = indexedDB.open("siteledger-offline");
    r.onerror = () => reject(r.error);
    r.onsuccess = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains("items")) { db.close(); resolve([]); return; }
      const g = db.transaction("items", "readonly").objectStore("items").getAll();
      g.onsuccess = () => {
        db.close();
        resolve((g.result as { clientKey: string; state: string; userId: string; display: { amount: string }; uncertain: boolean }[]).map((i) => ({ clientKey: i.clientKey, state: i.state, userId: i.userId, amount: i.display.amount, uncertain: i.uncertain })));
      };
    };
  }));
}

/** How many entries the office lists with this amount (the supervisor's own entries). */
async function officeCount(page: Page, amountText: string) {
  await page.goto("/en/entries");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  return page.locator("main").getByText(amountText, { exact: true }).filter({ visible: true }).count();
}

test("supervisor's phone goes offline: the entry and its bill photo are saved on the phone, kept across a reload, sent once as a draft", async ({ browser }) => {
  mkdirSync(OUT, { recursive: true });
  const ctx = await phone(browser);
  const page = await supervisor(ctx);
  supervisorState = await ctx.storageState();
  await page.goto("/en/entries/quick?kind=OUT");
  await expect(page.getByRole("heading", { name: "Quick entry" })).toBeVisible();
  // The service worker is installed and has the public offline page ready.
  await expect.poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.ready) && !!(await caches.match("/en/offline")))).toBe(true);

  await ctx.setOffline(true);
  await expect(page.getByTestId("offline-banner")).toBeVisible();
  await expect(page.getByTestId("offline-status")).toContainText("Offline");
  await fillEntry(page, "2731", "Synthetic offline cement");
  await page.getByLabel("Choose file").setInputFiles({ name: "bill.jpg", mimeType: "image/jpeg", buffer: BASE_JPEG });
  await expect(page.getByText("On this phone", { exact: true })).toBeVisible();
  await expect(page.getByText("It will reach the office as a draft; someone there checks it before it counts.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Record" })).toHaveCount(0);
  expect(await page.locator("main").innerText()).not.toMatch(BANNED);
  await shot(page, "48-offline-quick-en-360");
  await page.getByRole("button", { name: "Save on this phone" }).click();
  await expect(page.getByText("Saved on this phone. It will be sent as a draft when online.")).toBeVisible();
  await expect(page.getByTestId("offline-status")).toContainText("Offline · 1 waiting");

  // A half-typed next entry is kept on the device too (not only in memory).
  await page.getByLabel("Amount").filter({ visible: true }).fill("44");
  await page.getByLabel("Note").filter({ visible: true }).fill("Synthetic unfinished entry");
  await expect.poll(async () => page.evaluate(() => new Promise<boolean>((resolve) => {
    const r = indexedDB.open("siteledger-offline");
    r.onsuccess = () => { const g = r.result.transaction("meta").objectStore("meta").getAllKeys(); g.onsuccess = () => { r.result.close(); resolve((g.result as string[]).some((k) => k.startsWith("form:"))); }; };
  }))).toBe(true);

  const stored = await deviceItems(page);
  expect(stored).toHaveLength(1);
  expect(stored[0]).toMatchObject({ state: "saved", amount: "2731" });
  // Nothing secret is on the device.
  const raw = await page.evaluate(() => new Promise<string>((resolve) => {
    const r = indexedDB.open("siteledger-offline");
    r.onsuccess = () => { const g = r.result.transaction("items").objectStore("items").getAll(); g.onsuccess = () => { r.result.close(); resolve(JSON.stringify(g.result)); }; };
  }));
  expect(raw).not.toMatch(/password|session-token|authjs|totp|secret/iu);

  // Reload with no connection: the service worker shows the offline page (no signed-in page was cached).
  await page.reload();
  await expect(page.getByRole("heading", { name: "You are offline" })).toBeVisible();
  await expect(page.getByText("Entries saved on this device stay here.", { exact: false })).toBeVisible();
  await expect(page.getByText("Synthetic offline cement")).toHaveCount(0);
  await shot(page, "49-offline-page-shared-device-en-360");

  // Back online: the app sends it at start, as a draft, exactly once; the unfinished form comes back.
  await ctx.setOffline(false);
  await page.goto("/en/entries/quick?kind=OUT");
  await expect(page.getByText("Your unsaved entry was brought back.")).toBeVisible();
  await expect(page.getByLabel("Note").filter({ visible: true })).toHaveValue("Synthetic unfinished entry");
  await page.getByRole("button", { name: "Start fresh" }).click();
  await expect(page.getByLabel("Amount").filter({ visible: true })).toHaveValue("");
  await page.goto("/en/entries/offline");
  const sent = page.getByTestId("offline-item").filter({ hasText: "₹2,731.00" });
  await expect(sent).toHaveAttribute("data-state", "synced");
  await expect(sent.getByText("Sent as draft")).toBeVisible();
  await sent.getByRole("link", { name: "Open entry" }).click();
  await expect(page.locator("main").getByText("Draft").first()).toBeVisible();
  await expect(page.locator("main").getByText("bill", { exact: false }).first()).toBeVisible();
  expect(await officeCount(page, "₹2,731.00")).toBe(1);
  await ctx.close();
});

test("an answer lost mid-sync: sent again with the same id, the office keeps one draft", async ({ browser }) => {
  const ctx = await phone(browser, { serviceWorkers: "block", state: supervisorState });
  const page = await signedIn(ctx);
  await page.goto("/en/entries/quick?kind=OUT");
  await ctx.setOffline(true);
  await expect(page.getByTestId("offline-banner")).toBeVisible();
  await fillEntry(page, "2732", "Synthetic lost answer");
  await page.getByRole("button", { name: "Save on this phone" }).click();
  await expect(page.getByText("Saved on this phone. It will be sent as a draft when online.")).toBeVisible();

  // The office receives and saves it, but the answer never reaches the phone; then the network stays down for sync
  // calls until the waiting state has been checked.
  let lost = 0;
  let down = true;
  await page.route("**/api/offline/sync", async (route) => {
    if (lost === 0) {
      lost += 1;
      await route.fetch();
      await route.abort("connectionreset");
      return;
    }
    if (down) {
      await route.abort("internetdisconnected");
      return;
    }
    await route.continue();
  });
  await ctx.setOffline(false);
  await expect.poll(async () => (await deviceItems(page))[0]?.uncertain, { timeout: 20_000 }).toBe(true);
  expect(lost).toBe(1);
  await page.goto("/en/entries/offline");
  const item = page.getByTestId("offline-item").filter({ hasText: "₹2,732.00" });
  await expect(item).toHaveAttribute("data-state", "waiting");
  await expect(item.getByText("The last try got no answer.", { exact: false })).toBeVisible();
  // An answer-less item can only be sent again or deleted (with a warning), never edited.
  await expect(item.getByRole("link", { name: "Fix" })).toHaveCount(0);
  await item.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("alertdialog").getByText("The office may already have it", { exact: false })).toBeVisible();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
  down = false;
  await page.getByRole("button", { name: "Send now" }).click();
  await expect(item).toHaveAttribute("data-state", "synced");
  expect(await officeCount(page, "₹2,732.00")).toBe(1);
  await ctx.close();
});

test("session expiry keeps entries; another person on the same browser never sees or sends them; the owner sends them after signing in", async ({ browser }) => {
  const ctx = await phone(browser, { serviceWorkers: "block" });
  const page = await supervisor(ctx);
  await page.goto("/en/entries/quick?kind=OUT");
  await ctx.setOffline(true);
  await fillEntry(page, "2733", "Synthetic expired session");
  await page.getByRole("button", { name: "Save on this phone" }).click();
  await expect(page.getByText("Saved on this phone. It will be sent as a draft when online.")).toBeVisible();
  const mine = (await deviceItems(page))[0]!;

  // The session ends without a sign-out (expiry): the entry stays and asks for a sign-in.
  await ctx.clearCookies();
  await ctx.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(async () => (await deviceItems(page)).find((i) => i.clientKey === mine.clientKey)?.state, { timeout: 20_000 }).toBe("signin");

  // Another supervisor signs in on this browser: nothing of the first person is shown or sent.
  const other = creds().demo.otherSupervisor;
  await signIn(page, other.email, other.password);
  await expect(page.getByRole("heading", { name: /Welcome/u })).toBeVisible();
  await page.goto("/en/entries/offline");
  await expect(page.getByText("Nothing is waiting.")).toBeVisible();
  await expect(page.getByTestId("offline-item")).toHaveCount(0);
  await expect(page.getByTestId("offline-status")).toHaveCount(0);
  // Signing out with nothing unsent of their own leaves the first person's entry alone.
  await page.getByRole("button", { name: "My account" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/en\/login/u);
  expect((await deviceItems(page)).find((i) => i.clientKey === mine.clientKey)?.state).toBe("signin");

  // The owner signs in again: it is sent.
  const s = creds().demo.supervisor;
  await signIn(page, s.email, s.password);
  await expect(page.getByRole("heading", { name: /Welcome/u })).toBeVisible();
  await page.goto("/en/entries/offline");
  await expect(page.getByTestId("offline-item").filter({ hasText: "₹2,733.00" })).toHaveAttribute("data-state", "synced");
  expect(await officeCount(page, "₹2,733.00")).toBe(1);
  await ctx.close();
});

test("an own device opens without a connection: waiting entries and the entry form, in Gujarati and dark mode too", async ({ browser }) => {
  const ctx = await phone(browser, { state: supervisorState });
  const page = await signedIn(ctx);
  await page.goto("/en/entries/offline");
  await page.getByRole("switch", { name: "This is my own phone" }).click();
  await expect(page.getByRole("switch", { name: "This is my own phone" })).toBeChecked();
  // Opening quick entry once keeps the form's choices (no amounts or entries) on this device.
  await page.goto("/en/entries/quick?kind=OUT");
  await expect(page.getByRole("heading", { name: "Quick entry" })).toBeVisible();
  await expect.poll(() => page.evaluate(async () => !!(await caches.match("/en/offline")) && !!(await caches.match("/gu/offline")))).toBe(true);
  await expect.poll(() => page.evaluate(() => new Promise<boolean>((resolve) => {
    const r = indexedDB.open("siteledger-offline");
    r.onsuccess = () => { const g = r.result.transaction("meta").objectStore("meta").getAllKeys(); g.onsuccess = () => { r.result.close(); resolve((g.result as string[]).some((k) => k.startsWith("snapshot:"))); }; };
  }))).toBe(true);

  await ctx.setOffline(true);
  await page.goto("/en/entries/quick?kind=OUT").catch(() => undefined);
  await expect(page.getByRole("heading", { name: "You are offline" })).toBeVisible();
  await expect(page.getByText("Mahesh Patel", { exact: false })).toBeVisible();
  await expect(page.getByRole("heading", { name: "New entry (saved on this phone)" })).toBeVisible();
  await fillEntry(page, "2734", "Synthetic cold start");
  await page.getByRole("button", { name: "Save on this phone" }).click();
  await expect(page.getByTestId("offline-home-count")).toHaveText("1 entry waiting on this phone.");
  expect(await page.locator("main").innerText()).not.toMatch(BANNED);
  await shot(page, "50-offline-page-own-device-en-360");

  // Gujarati, dark: the same page from the cache.
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/gu/entries/offline").catch(() => undefined);
  await expect(page.getByRole("heading", { name: "તમે ઓફલાઇન છો" })).toBeVisible();
  const gu = await page.locator("main").innerText();
  expect(gu).not.toMatch(BANNED_GU);
  expect(gu).not.toMatch(BANNED);
  await shot(page, "51-offline-page-own-device-gu-dark-360");

  await ctx.setOffline(false);
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/en/entries/offline");
  await expect(page.getByTestId("offline-item").filter({ hasText: "₹2,734.00" })).toHaveAttribute("data-state", "synced");
  await ctx.close();
});

test("a possible duplicate waits for the person; sign-out asks before deleting unsent entries", async ({ browser }) => {
  const ctx = await phone(browser, { serviceWorkers: "block" });
  const page = await supervisor(ctx);
  await page.goto("/en/entries/quick?kind=OUT");
  await ctx.setOffline(true);
  // Same day, amount, category and site as the first journey's entry: the office will ask before saving it.
  await fillEntry(page, "2731", "Synthetic possible duplicate");
  await page.getByRole("button", { name: "Save on this phone" }).click();
  await expect(page.getByText("Saved on this phone. It will be sent as a draft when online.")).toBeVisible();
  await ctx.setOffline(false);
  await page.goto("/en/entries/offline");
  const dup = page.getByTestId("offline-item").filter({ hasText: "Synthetic possible duplicate" });
  await expect(dup).toHaveAttribute("data-state", "review");
  await expect(dup.getByText("The office already has a similar entry.", { exact: false })).toBeVisible();
  await expect(page.getByTestId("offline-status")).toContainText("1 needs attention");
  await shot(page, "52-offline-queue-review-en-360");

  // Gujarati, dark, on a phone.
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/gu/entries/offline");
  await expect(page.getByRole("heading", { name: "આ ફોનમાં સાચવેલી" })).toBeVisible();
  expect(await page.locator("main").innerText()).not.toMatch(BANNED_GU);
  await shot(page, "53-offline-queue-gu-dark-360");
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/en/entries/offline");

  // Sign-out with an unsent entry: asked first. Cancel keeps everything.
  await page.getByRole("button", { name: "My account" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  const ask = page.getByRole("alertdialog", { name: "1 entry has not been sent" });
  await expect(ask).toBeVisible();
  await shot(page, "54-offline-sign-out-ask-en-360");
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(page).toHaveURL(/\/en\/entries\/offline/u);
  expect((await deviceItems(page)).some((i) => i.state === "review")).toBe(true);

  // Delete and sign out: nothing of this person is left on the device.
  await page.getByRole("button", { name: "My account" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.getByRole("alertdialog", { name: "1 entry has not been sent" }).getByRole("button", { name: "Delete 1 entry and sign out" }).click();
  await expect(page).toHaveURL(/\/en\/login/u);
  const left = await deviceItems(page);
  expect(left.filter((i) => i.userId)).toHaveLength(0);
  await ctx.close();
});

test("queue screen on a desktop", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, storageState: supervisorState });
  const page = await signedIn(ctx);
  await page.goto("/en/entries/offline");
  await expect(page.getByRole("heading", { name: "Saved on this phone" })).toBeVisible();
  await expect(page.getByRole("switch", { name: "This is my own phone" })).toBeVisible();
  expect(await page.locator("main").innerText()).not.toMatch(BANNED);
  await shot(page, "55-offline-queue-en-1280");
  await ctx.close();
});

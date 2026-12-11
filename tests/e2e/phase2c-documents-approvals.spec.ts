/**
 * Phase 2 Package 3 journeys on the SYNTHETIC "Demo Builders (test)" organization (seed-e2e.ts): a bill photo taken
 * with quick entry (location and camera details removed on upload), an approval rule with a SYNTHETIC amount (not the
 * contractor's), the approval queue (approve, then record; reject with a reason), and a recurring entry that only makes
 * drafts. Self-contained: it adds its own site, and the starter categories if an earlier spec has not.
 * Screenshots go to docs/screenshots/phase-2/.
 */
import { mkdirSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { creds, freshTotp, signIn, typeOtp } from "./helpers";
import { FAKE_CAMERA, FAKE_GPS_MARKER, jpegWithMetadata } from "../support/images";

const OUT = "docs/screenshots/phase-2";
const BANNED = /\b(debit|credit|journal|ledger|voucher|Dr|Cr)\b/iu;
const BANNED_GU = /ડેબિટ|ક્રેડિટ|જર્નલ|લેજર|વાઉચર|ખાતાવહી/u;
const SITE = "Synthetic Approval Site";
const RULE = "Synthetic test rule: material from 1,000";
const REJECT_REASON = "Synthetic check: bill is for another site";
test.describe.configure({ mode: "serial" });
test.setTimeout(300_000);

type State = Awaited<ReturnType<Awaited<ReturnType<Browser["newContext"]>>["storageState"]>>;
let ownerState: State;
let supervisorState: State;
let approvedUrl = "";
let rejectedUrl = "";
const totpState: { code?: string } = {};

async function shot(page: Page, name: string) {
  await page.waitForLoadState("networkidle");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `horizontal overflow on ${name}`).toBeLessThanOrEqual(1);
  await expect(page.locator("h1").filter({ visible: true })).toHaveCount(1);
  await page.screenshot({ path: `${OUT}/${name}.jpg`, type: "jpeg", quality: 70, fullPage: true });
}

async function selectByText(scope: Page | ReturnType<Page["getByRole"]>, label: string, text: string) {
  const sel = scope.getByLabel(label);
  const value = await sel.locator("option", { hasText: text }).first().getAttribute("value");
  await sel.selectOption(value!);
}

/** A bill photo with a (fake) GPS position, camera serial, XMP and comment, as a phone camera would write them. */
const billPhoto = (name: string) => ({ name, mimeType: "image/jpeg", buffer: jpegWithMetadata({ orientation: 6, date: "2026:12:01 10:15:00" }) });

/** Quick entry as the supervisor: amount, Material, the site, a bill photo, then send for approval. */
async function quickEntryWithPhoto(page: Page, amount: string, file: string) {
  await page.goto("/en/entries/quick?kind=OUT");
  await expect(page.getByRole("heading", { name: "Quick entry" })).toBeVisible();
  await page.getByLabel("Amount").filter({ visible: true }).fill(amount);
  await page.getByRole("button", { name: "Material", exact: true }).click();
  await selectByText(page, "Site", SITE);
  // The synthetic rule asks for a bill: sending is not offered until one is attached.
  await expect(page.getByText("Add the bill photo: this entry needs it for approval.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send for approval" })).toHaveCount(0);
  await page.getByLabel("Choose file").setInputFiles(billPhoto(file));
  await expect(page.getByText("Uploaded")).toBeVisible();
  await expect(page.getByText("This entry will be sent for approval.")).toBeVisible();
  await page.getByRole("button", { name: "Send for approval" }).click();
  await expect(page.getByText("Sent for approval.")).toBeVisible();
  // The form clears for the next entry (and the photo list with it).
  await expect(page.getByLabel("Amount").filter({ visible: true })).toHaveValue("");
  await expect(page.getByText("Uploaded")).toHaveCount(0);
}

test("owner adds a site and a synthetic approval rule that needs a bill", async ({ browser }) => {
  mkdirSync(OUT, { recursive: true });
  const o = creds().demo.owner;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await ctx.newPage();
  await signIn(page, o.email, o.password);
  await typeOtp(page, await freshTotp(page, o.totpSecret, totpState));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("heading", { name: /Welcome/u })).toBeVisible();
  ownerState = await ctx.storageState();

  await page.goto("/en/sites/new");
  await page.getByLabel("Site code").fill("P3-001");
  await page.getByLabel("Site name").fill(SITE);
  await selectByText(page, "Supervisor", "Mahesh Patel");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Site added.")).toBeVisible();

  // Categories: the starter list (if an earlier spec has not added it) with Material approved.
  await page.goto("/en/settings/categories");
  await expect(page.getByRole("heading", { name: "Categories" })).toBeVisible();
  if (await page.getByText("No categories yet").isVisible()) {
    await page.getByRole("button", { name: "Add starter list" }).click();
    const sd = page.getByRole("dialog", { name: "Starter categories" });
    await sd.getByRole("button", { name: /^Add \d+ categories$/u }).click();
    await expect(sd).toBeHidden();
  }
  const material = page.locator("li").filter({ has: page.getByText("Material", { exact: true }) });
  if (await material.getByRole("button", { name: "Approve" }).count()) {
    await material.getByRole("button", { name: "Approve" }).click();
    await page.getByRole("alertdialog", { name: "Approve Material?" }).getByRole("button", { name: "Approve" }).click();
    await expect(page.getByText("Category approved.")).toBeVisible();
  }

  // No rules are seeded: the owner decides. The amount here is synthetic test data.
  await page.goto("/en/settings/approvals");
  await expect(page.getByRole("heading", { name: "Approval rules" })).toBeVisible();
  await expect(page.getByText("No approval rules yet.")).toBeVisible();
  await page.getByRole("button", { name: "Add rule" }).click();
  const d = page.getByRole("dialog", { name: "New approval rule" });
  await d.getByLabel("Rule name").fill(RULE);
  await selectByText(d, "Kind of entry", "Money paid");
  await d.getByLabel("Amount at or above").fill("1000");
  await selectByText(d, "Category", "Material");
  await d.getByText("A bill or receipt must be attached").click();
  await d.getByRole("button", { name: "Save" }).click();
  await expect(d).toBeHidden();
  await expect(page.getByText(RULE)).toBeVisible();
  await expect(page.getByText("Needs a bill or receipt")).toBeVisible();
  await shot(page, "30-approval-rules-en-1280");
  await ctx.close();
});

test("supervisor on a phone: bill photo first, sent for approval; location and camera details are removed", async ({ browser }) => {
  const s = creds().demo.supervisor;
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 } });
  const page = await ctx.newPage();
  await signIn(page, s.email, s.password);
  await expect(page.getByRole("heading", { name: /Welcome/u })).toBeVisible();
  supervisorState = await ctx.storageState();

  await page.goto("/en/entries/quick?kind=OUT");
  await expect(page.getByRole("heading", { name: "Bill photo" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Take photo" })).toBeVisible();
  await quickEntryWithPhoto(page, "1800", "bill-cement.jpg");
  expect(await page.locator("main").innerText()).not.toMatch(BANNED);
  await quickEntryWithPhoto(page, "1200", "bill-sand.jpg");
  await page.getByLabel("Amount").filter({ visible: true }).fill("1500");
  await page.getByRole("button", { name: "Material", exact: true }).click();
  await expect(page.getByText("Add the bill photo: this entry needs it for approval.")).toBeVisible();
  await shot(page, "31-quick-bill-photo-en-360");
  // Not an approver: the approval queue is not offered.
  await page.goto("/en/approvals");
  await expect(page.getByText("Page not found")).toBeVisible();
  await ctx.close();

  // The stored photo: the owner opens it; none of the fake GPS / camera text survives.
  const octx = await browser.newContext({ storageState: ownerState, viewport: { width: 1280, height: 860 } });
  const op = await octx.newPage();
  await op.goto("/en/approvals");
  const card = op.locator("li").filter({ hasText: "₹1,800.00" });
  await expect(card.getByText("1 document")).toBeVisible();
  approvedUrl = (await card.getByRole("link").first().getAttribute("href"))!;
  await op.goto(approvedUrl);
  // Streaming can briefly leave a hidden copy of the card outside <main>: look only at the visible page content.
  const main = op.locator("main");
  await expect(main.getByText("Bills and receipts").filter({ visible: true })).toBeVisible();
  const href = (await main.getByRole("link", { name: "Open bill-cement.jpg" }).filter({ visible: true }).getAttribute("href"))!;
  const res = await op.request.get(href);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("image/jpeg");
  const body = (await res.body()).toString("latin1");
  expect(body).not.toContain(FAKE_GPS_MARKER);
  expect(body).not.toContain(FAKE_CAMERA);
  // Kept: when the photo was taken (shown with the document).
  await expect(main.getByText("Photo taken 01-12-2026").filter({ visible: true })).toBeVisible();
  await octx.close();
});

test("approval queue: the owner approves one (then records it) and rejects the other with a reason", async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: ownerState, viewport: { width: 1280, height: 860 } });
  const page = await ctx.newPage();
  await page.goto("/en/approvals");
  await expect(page.getByRole("heading", { name: "Approvals" })).toBeVisible();
  await expect(page.getByText(`Rule: ${RULE}`).first()).toBeVisible();
  await shot(page, "32-approvals-en-1280");

  const sand = page.locator("li").filter({ hasText: "₹1,200.00" });
  rejectedUrl = (await sand.getByRole("link").first().getAttribute("href"))!;
  await sand.getByRole("button", { name: "Reject" }).click();
  const rd = page.getByRole("dialog", { name: "Reject this entry?" });
  await rd.getByLabel("Reason").fill(REJECT_REASON);
  await rd.getByRole("button", { name: "Reject" }).click();
  await expect(page.getByText("Sent back with your reason")).toBeVisible();

  const cement = page.locator("li").filter({ hasText: "₹1,800.00" });
  await cement.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Entry approved.")).toBeVisible();
  await expect(page.locator("li").filter({ hasText: "₹1,800.00" })).toHaveCount(0);

  // Approving did not record it: recording is a separate step.
  await page.goto(approvedUrl);
  await expect(page.getByText("Approved").first()).toBeVisible();
  await page.getByRole("button", { name: "Record" }).click();
  await page.getByRole("alertdialog", { name: "Record this entry?" }).getByRole("button", { name: "Record" }).click();
  await expect(page.getByText("Entry recorded.")).toBeVisible();
  // Documents of a recorded entry are kept: they can no longer be removed.
  await expect(page.getByRole("button", { name: /^Remove bill-cement/u })).toHaveCount(0);
  await shot(page, "33-entry-documents-en-1280");
  await ctx.close();

  const sctx = await browser.newContext({ storageState: supervisorState, viewport: { width: 360, height: 780 } });
  const sp = await sctx.newPage();
  await sp.goto(rejectedUrl);
  await expect(sp.getByText(`Sent back: ${REJECT_REASON}`)).toBeVisible();
  await expect(sp.getByRole("button", { name: /^Remove bill-sand/u })).toBeVisible();
  expect(await sp.locator("main").innerText()).not.toMatch(BANNED);
  await shot(sp, "34-returned-entry-en-360");
  await sctx.close();
});

test("recurring entry: makes a draft once per date, never records it; pause and resume", async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: ownerState, viewport: { width: 768, height: 1024 } });
  const page = await ctx.newPage();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  await page.goto("/en/entries/recurring");
  await expect(page.getByRole("heading", { name: "Recurring entries" })).toBeVisible();
  await expect(page.getByText("A recurring entry only makes drafts.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "New recurring entry" }).click();
  const d = page.getByRole("dialog", { name: "New recurring entry" });
  await d.getByLabel("Name", { exact: true }).fill("Synthetic mixer hire");
  await d.getByLabel("Amount").fill("3000");
  await selectByText(d, "Paid for", "Material");
  await selectByText(d, "Site", SITE);
  const from = d.getByLabel("Paid from");
  await from.selectOption({ index: 1 });
  await d.getByLabel("Day of the month").selectOption(String(Number(today.slice(8, 10))));
  await d.getByRole("button", { name: "Save" }).click();
  await expect(d).toBeHidden();
  await expect(page.getByText("Synthetic mixer hire")).toBeVisible();

  await page.getByRole("button", { name: "Make due drafts now" }).click();
  await expect(page.getByText("1 draft made")).toBeVisible();
  await expect(page.getByRole("link", { name: "Draft made" })).toBeVisible();
  // Running again for the same date makes nothing new.
  await page.getByRole("button", { name: "Make due drafts now" }).click();
  await expect(page.getByText("No draft was due")).toBeVisible();
  await expect(page.getByRole("link", { name: "Draft made" })).toHaveCount(1);

  await page.getByRole("button", { name: "Pause" }).click();
  await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();
  await page.getByRole("button", { name: "Resume" }).click();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await shot(page, "35-recurring-en-768");

  // The draft is a draft: nothing was recorded or approved automatically.
  await page.getByRole("link", { name: "Draft made" }).click();
  await expect(page.getByText("Draft").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Record" })).toHaveCount(0);
  await ctx.close();
});

test("approvals, rules, recurring and bill photos fit phone, tablet and desktop in Gujarati and English, light and dark", async ({ browser }) => {
  const views = [
    { w: 360, h: 780, locale: "gu", theme: "dark", state: supervisorState, who: "supervisor" },
    { w: 768, h: 1024, locale: "gu", theme: "light", state: ownerState, who: "owner" },
    { w: 1280, h: 860, locale: "en", theme: "dark", state: ownerState, who: "owner" },
  ] as const;
  for (const v of views) {
    const ctx = await browser.newContext({ storageState: v.state, colorScheme: v.theme, viewport: { width: v.w, height: v.h } });
    const page = await ctx.newPage();
    if (v.who === "supervisor") {
      await page.goto(`/${v.locale}/entries/quick?kind=OUT`);
      await shot(page, `36-quick-photo-${v.locale}-${v.theme}-${v.w}`);
      expect(await page.locator("main").innerText()).not.toMatch(BANNED_GU);
      await page.goto(`/${v.locale}${rejectedUrl.replace(/^\/en/u, "")}`);
      await shot(page, `37-returned-${v.locale}-${v.theme}-${v.w}`);
      expect(await page.locator("main").innerText()).not.toMatch(BANNED_GU);
    } else {
      for (const [path, name] of [["/approvals", "38-approvals"], ["/settings/approvals", "39-rules"], ["/entries/recurring", "40-recurring"]] as const) {
        await page.goto(`/${v.locale}${path}`);
        await shot(page, `${name}-${v.locale}-${v.theme}-${v.w}`);
      }
    }
    await ctx.close();
  }
});

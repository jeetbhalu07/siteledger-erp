/**
 * Phase 2 PR 1 journeys on the SYNTHETIC "Demo Builders (test)" organization (seed-e2e.ts): parties with the duplicate
 * warning, a full site record, status, milestones, progress and a photo from a supervisor's phone, and site isolation
 * for a second supervisor. Screenshots go to docs/screenshots/phase-2/.
 */
import { mkdirSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { creds, freshTotp, signIn, typeOtp } from "./helpers";

const OUT = "docs/screenshots/phase-2";
const BANNED = /\b(debit|credit|journal|ledger|voucher|Dr|Cr)\b/iu;
const PNG_1PX = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cf000000020001e221bc330000000049454e44ae426082",
  "hex",
);
test.describe.configure({ mode: "serial" });
test.setTimeout(300_000);

type State = Awaited<ReturnType<Awaited<ReturnType<Browser["newContext"]>>["storageState"]>>;
let ownerState: State;
let supervisorState: State;
let siteUrl = "";
const totpState: { code?: string } = {};

async function shot(page: Page, name: string) {
  await page.waitForLoadState("networkidle");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `horizontal overflow on ${name}`).toBeLessThanOrEqual(1);
  await expect(page.locator("h1").filter({ visible: true })).toHaveCount(1);
  await page.screenshot({ path: `${OUT}/${name}.jpg`, type: "jpeg", quality: 70, fullPage: true });
}

async function selectByText(page: Page, label: string, text: string) {
  const sel = page.getByLabel(label);
  const value = await sel.locator("option", { hasText: text }).first().getAttribute("value");
  await sel.selectOption(value!);
}

test("owner adds a client (with the duplicate warning) and a supplier", async ({ browser }) => {
  mkdirSync(OUT, { recursive: true });
  const o = creds().demo.owner;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await ctx.newPage();
  await signIn(page, o.email, o.password);
  await typeOtp(page, await freshTotp(page, o.totpSecret, totpState));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("heading", { name: /Welcome/u })).toBeVisible();
  ownerState = await ctx.storageState();

  await page.goto("/en/parties");
  await expect(page.getByText("No parties yet")).toBeVisible();
  await page.getByRole("link", { name: "Add party" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Synthetic Client Developers");
  await page.getByRole("button", { name: "Client", exact: true }).click();
  await page.getByLabel("Mobile number").first().fill("9876543210");
  await shot(page, "01-party-new-en-1280");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/Party P-\d{4} added/u)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Synthetic Client Developers" })).toBeVisible();

  // Same name again: the likely duplicate is shown and nothing is saved until the user decides.
  await page.goto("/en/parties/new");
  await page.getByLabel("Name", { exact: true }).fill("synthetic client  developers");
  await page.getByRole("button", { name: "Supplier", exact: true }).click();
  await page.getByRole("button", { name: "Save" }).click();
  const dup = page.getByRole("dialog", { name: "This party may already exist" });
  await expect(dup).toBeVisible();
  await expect(dup.getByText(/Synthetic Client Developers/u)).toBeVisible();
  await shot(page, "02-party-duplicate-en-1280");
  await dup.getByRole("button", { name: "Go back" }).click();

  // A supplier with tax and bank details (stored encrypted).
  await page.getByLabel("Name", { exact: true }).fill("Synthetic Cement Traders");
  await page.getByRole("button", { name: "Add tax or bank details" }).click();
  await page.getByLabel("PAN").fill("ABCDE1234F");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/Party P-\d{4} added/u)).toBeVisible();
  await page.goto("/en/parties");
  await expect(page.getByText("Synthetic Cement Traders").filter({ visible: true }).first()).toBeVisible();
  await shot(page, "03-parties-en-1280");
  await ctx.close();
});

test("owner adds a site with client, contract record and supervisor; changes status and adds a milestone", async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: ownerState, viewport: { width: 1280, height: 860 } });
  const page = await ctx.newPage();
  await page.goto("/en/sites");
  await expect(page.getByText("No sites yet")).toBeVisible();
  await page.getByRole("link", { name: "Add site" }).click();
  await expect(page.getByLabel("Site code")).toHaveValue("S-001");
  await page.getByLabel("Site name").fill("Synthetic Riverside Tower");
  await selectByText(page, "Client", "Synthetic Client Developers");
  await page.getByLabel("Type of work").selectOption("RESIDENTIAL");
  await selectByText(page, "Supervisor", "Mahesh Patel");
  await page.getByLabel("Contract type").selectOption("LUMP_SUM");
  await page.getByLabel("Contract amount").fill("12500000");
  await page.getByLabel("Start date").fill("2026-04-01");
  await page.getByLabel("Expected finish").fill("2027-03-31");
  await page.getByLabel("City").fill("Surat");
  await shot(page, "04-site-new-en-1280");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Site added.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Synthetic Riverside Tower" })).toBeVisible();
  siteUrl = new URL(page.url()).pathname.replace(/^\/en/u, "");
  await expect(page.getByText("₹1,25,00,000.00")).toBeVisible();
  await expect(page.getByText("Not started", { exact: true }).first()).toBeVisible();

  await page.getByRole("button", { name: "Change status" }).click();
  const st = page.getByRole("dialog", { name: "Change status" });
  await st.getByLabel("New status").selectOption("ACTIVE");
  await st.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Status changed.")).toBeVisible();
  await expect(page.getByText("Running", { exact: true }).first()).toBeVisible();
  await shot(page, "05-site-overview-en-1280");

  await page.getByRole("tab", { name: "Work" }).click();
  await page.getByRole("button", { name: "Add milestone" }).click();
  const md = page.getByRole("dialog", { name: "Add milestone" });
  await md.getByLabel("Milestone", { exact: true }).fill("Foundation");
  await md.getByLabel("Planned date").fill("2026-06-30");
  await md.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Milestone saved.")).toBeVisible();

  // A second site for the other supervisor (used for the isolation check).
  await page.goto("/en/sites/new");
  await page.getByLabel("Site code").fill("S-002");
  await page.getByLabel("Site name").fill("Synthetic Hill Bungalow");
  await selectByText(page, "Supervisor", "Suresh Joshi");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Site added.")).toBeVisible();
  await page.goto("/en/sites");
  await shot(page, "06-sites-en-1280");
  await ctx.close();
});

test("supervisor on a phone sees only their site, records progress and adds a photo", async ({ browser }) => {
  const s = creds().demo.supervisor;
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 } });
  const page = await ctx.newPage();
  await signIn(page, s.email, s.password);
  await expect(page.getByRole("heading", { name: /Welcome/u })).toBeVisible();
  supervisorState = await ctx.storageState();
  await page.goto("/en/sites");
  await expect(page.getByText("Synthetic Riverside Tower").filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText("Synthetic Hill Bungalow").filter({ visible: true })).toHaveCount(0);
  await page.getByText("Synthetic Riverside Tower").filter({ visible: true }).first().click();
  await expect(page.getByRole("heading", { name: "Synthetic Riverside Tower" })).toBeVisible();
  // Supervisors record work; they cannot edit the site or its status, and do not see the contract value.
  await expect(page.getByText("₹1,25,00,000.00")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Edit site" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Change status" })).toHaveCount(0);

  await page.getByRole("button", { name: "Add progress" }).click();
  const pd = page.getByRole("dialog", { name: "Add progress" });
  await pd.getByLabel("Work done (%)").fill("35");
  await pd.getByLabel(/Note/u).fill("Plinth done");
  await pd.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Progress saved.")).toBeVisible();
  await expect(page.getByText("35% work done").first()).toBeVisible();

  await page.getByRole("tab", { name: "Photos and documents" }).click();
  await expect(page.getByText("Add document")).toHaveCount(0);
  await page.locator('input[type=file][accept^="image"]').setInputFiles({ name: "plinth.png", mimeType: "image/png", buffer: PNG_1PX });
  await expect(page.getByText("File added.")).toBeVisible();
  await expect(page.getByRole("img", { name: "plinth.png" })).toBeVisible();
  const text = await page.locator("main").innerText();
  expect(text).not.toMatch(BANNED);
  await shot(page, "07-site-photos-supervisor-en-360");
  await ctx.close();
});

test("another supervisor cannot open the first site, even by its address", async ({ browser }) => {
  const s = creds().demo.otherSupervisor;
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 } });
  const page = await ctx.newPage();
  await signIn(page, s.email, s.password);
  await expect(page.getByRole("heading", { name: /Welcome/u })).toBeVisible();
  await page.goto("/en/sites");
  await expect(page.getByText("Synthetic Hill Bungalow").filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText("Synthetic Riverside Tower")).toHaveCount(0);
  // Pages stream, so the answer is the "not found" page (the file route below answers a real 404).
  await page.goto(`/en${siteUrl}`);
  await expect(page.getByText("Page not found")).toBeVisible();
  await expect(page.getByText("Synthetic Riverside Tower")).toHaveCount(0);
  // The photo of the other site is not readable either.
  const photos = await browser.newContext({ storageState: supervisorState });
  const sp = await photos.newPage();
  await sp.goto(`/en${siteUrl}`);
  await sp.getByRole("tab", { name: "Photos and documents" }).click();
  const src = await sp.getByRole("img", { name: "plinth.png" }).getAttribute("src");
  await photos.close();
  const r = await page.request.get(src!);
  expect(r.status()).toBe(404);
  await ctx.close();
});

test("site and party screens fit phone, tablet and desktop in Gujarati and English, light and dark", async ({ browser }) => {
  const views = [
    { w: 360, h: 780, locale: "gu", theme: "dark", state: supervisorState, who: "supervisor" },
    { w: 768, h: 1024, locale: "gu", theme: "light", state: ownerState, who: "owner" },
    { w: 768, h: 1024, locale: "en", theme: "dark", state: ownerState, who: "owner" },
  ] as const;
  for (const v of views) {
    const ctx = await browser.newContext({ storageState: v.state, colorScheme: v.theme, viewport: { width: v.w, height: v.h } });
    const page = await ctx.newPage();
    await page.goto(`/${v.locale}/sites`);
    await shot(page, `10-sites-${v.who}-${v.locale}-${v.theme}-${v.w}`);
    await page.goto(`/${v.locale}${siteUrl}`);
    await shot(page, `11-site-${v.who}-${v.locale}-${v.theme}-${v.w}`);
    if (v.who === "supervisor") expect(await page.locator("main").innerText()).not.toMatch(/ડેબિટ|ક્રેડિટ|જર્નલ|લેજર|વાઉચર|ખાતાવહી/u);
    if (v.who === "owner") {
      await page.goto(`/${v.locale}/parties`);
      await shot(page, `12-parties-${v.locale}-${v.theme}-${v.w}`);
      await page.goto(`/${v.locale}${siteUrl}/edit`);
      await shot(page, `13-site-edit-${v.locale}-${v.theme}-${v.w}`);
    }
    await ctx.close();
  }
});

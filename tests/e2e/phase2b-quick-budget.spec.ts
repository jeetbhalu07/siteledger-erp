/**
 * Phase 2 PR 2 journeys on the SYNTHETIC "Demo Builders (test)" organization (seed-e2e.ts): starter categories and
 * their approval, quick entry from a supervisor's phone (duplicate warning, repeat), and a site budget prepared by
 * one person and approved by another. Self-contained: it adds its own site. Screenshots go to docs/screenshots/phase-2/.
 *
 * The timing recorded here is MACHINE time for a scripted entry (page ready → saved). It is not the human
 * 10–15 second target, which needs a person on a real phone at a site.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { creds, freshTotp, signIn, typeOtp } from "./helpers";

const OUT = "docs/screenshots/phase-2";
const BANNED = /\b(debit|credit|journal|ledger|voucher|Dr|Cr)\b/iu;
const BANNED_GU = /ડેબિટ|ક્રેડિટ|જર્નલ|લેજર|વાઉચર|ખાતાવહી/u;
const SITE = "Synthetic Quick Site";
test.describe.configure({ mode: "serial" });
test.setTimeout(300_000);

type State = Awaited<ReturnType<Awaited<ReturnType<Browser["newContext"]>>["storageState"]>>;
let ownerState: State;
let supervisorState: State;
let budgetUrl = "";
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

async function approveCategory(page: Page, name: string) {
  const row = page.locator("li").filter({ has: page.getByText(name, { exact: true }) });
  await row.getByRole("button", { name: "Approve" }).click();
  const d = page.getByRole("alertdialog", { name: `Approve ${name}?` });
  await d.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Category approved.")).toBeVisible();
}

test("owner adds a site, the starter categories (as drafts) and approves two of them", async ({ browser }) => {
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
  await page.getByLabel("Site code").fill("Q-001");
  await page.getByLabel("Site name").fill(SITE);
  await selectByText(page, "Supervisor", "Mahesh Patel");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Site added.")).toBeVisible();
  await expect(page.getByRole("heading", { name: SITE })).toBeVisible();
  await expect(page).toHaveURL(/\/sites\/[0-9a-f-]{36}$/u);
  await expect(page.getByRole("link", { name: "Budget" })).toBeVisible();
  budgetUrl = `${new URL(page.url()).pathname.replace(/^\/en/u, "")}/budget`;

  await page.goto("/en/settings/categories");
  await expect(page.getByText("No categories yet")).toBeVisible();
  await page.getByRole("button", { name: "Add starter list" }).click();
  const sd = page.getByRole("dialog", { name: "Starter categories" });
  await expect(sd.getByText(/Suggestions only/u)).toBeVisible();
  await sd.getByRole("button", { name: /^Add \d+ categories$/u }).click();
  await expect(sd).toBeHidden();
  // Everything starts as a draft until an owner approves where its money goes.
  await expect(page.getByText("Waiting for approval").filter({ visible: true }).first()).toBeVisible();
  await approveCategory(page, "Material");
  await approveCategory(page, "Labour wages");
  await shot(page, "20-categories-en-1280");
  await page.getByRole("tab", { name: "Cost heads" }).click();
  await expect(page.getByText("Machinery and fuel")).toBeVisible();
  await ctx.close();
});

test("supervisor on a phone: quick entry as a draft and the duplicate warning (machine timing recorded)", async ({ browser }) => {
  const s = creds().demo.supervisor;
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 } });
  const page = await ctx.newPage();
  await signIn(page, s.email, s.password);
  await expect(page.getByRole("heading", { name: /Welcome/u })).toBeVisible();
  supervisorState = await ctx.storageState();

  await page.goto("/en/entries/quick?kind=OUT");
  await expect(page.getByRole("heading", { name: "Quick entry" })).toBeVisible();
  const amount = page.getByLabel("Amount").filter({ visible: true });
  await expect(amount).toBeFocused();
  // Unapproved categories are marked. (With one site it is chosen already; this supervisor has two.)
  await expect(page.getByRole("button", { name: /Transport\s*Not approved yet/u })).toBeVisible();
  const t0 = Date.now();
  await amount.fill("1500");
  await page.getByRole("button", { name: "Material", exact: true }).click();
  await selectByText(page, "Site", SITE);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved.")).toBeVisible();
  const machineMs = Date.now() - t0;
  expect(await page.locator("main").innerText()).not.toMatch(BANNED);
  await shot(page, "21-quick-supervisor-en-360");

  // The same amount, category, site and day again: a warning, and nothing saved until the user decides.
  await amount.fill("1500");
  await page.getByRole("button", { name: "Material", exact: true }).click();
  await selectByText(page, "Site", SITE);
  await page.getByRole("button", { name: "Save draft" }).click();
  const dup = page.getByRole("alertdialog", { name: "This may already be entered" });
  await expect(dup).toBeVisible();
  await shot(page, "22-quick-duplicate-en-360");
  await dup.getByRole("button", { name: "Save anyway" }).click();
  await expect(page.getByText("Draft saved.")).toBeVisible();
  // A supervisor's entries stay drafts for the office; drafts are not offered for repeating.
  await expect(page.getByRole("link", { name: /^Repeat the entry/u })).toHaveCount(0);

  // Budgets are commercial information: not for supervisors, not even by address.
  await page.goto(`/en${budgetUrl.replace(/\/budget$/u, "")}`);
  await expect(page.getByRole("heading", { name: SITE })).toBeVisible();
  await expect(page.getByRole("link", { name: "Budget" })).toHaveCount(0);
  await page.goto(`/en${budgetUrl}`);
  await expect(page.getByText("Page not found")).toBeVisible();

  writeFileSync(`${OUT}/quick-entry-machine-timing.json`, `${JSON.stringify({
    note: "Machine time for a scripted quick entry in a 360 px browser (fill amount, tap category, save draft, until the saved message). Not the human 10–15 s target, which is unverified.",
    viewport: "360x780", machineMs,
  }, null, 2)}\n`);
  test.info().annotations.push({ type: "quick-entry machine time (ms)", description: String(machineMs) });
  await ctx.close();
});

test("owner records a quick entry and repeats it as a new entry", async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: ownerState, viewport: { width: 360, height: 780 } });
  const page = await ctx.newPage();
  await page.goto("/en/entries/quick?kind=OUT");
  const amount = page.getByLabel("Amount").filter({ visible: true });
  await amount.fill("2500");
  await page.getByRole("button", { name: "Labour wages", exact: true }).click();
  await selectByText(page, "Site", SITE);
  await page.getByRole("button", { name: "Record" }).click();
  await expect(page.getByText("Entry recorded.")).toBeVisible();

  await page.getByRole("link", { name: "Repeat the entry of ₹2,500.00" }).first().click();
  await expect(page.getByText(/Repeating an earlier entry/u)).toBeVisible();
  await expect(amount).toHaveValue("2500.00");
  await expect(page.getByRole("button", { name: "Labour wages", exact: true })).toHaveAttribute("aria-pressed", "true");
  await shot(page, "23-quick-repeat-en-360");
  await page.getByRole("button", { name: "Record" }).click();
  // Same day, amount, category and site: the warning comes first.
  await page.getByRole("alertdialog", { name: "This may already be entered" }).getByRole("button", { name: "Save anyway" }).click();
  await expect(page.getByText("Entry recorded.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Repeat the entry of ₹2,500.00" })).toHaveCount(2);
  await ctx.close();
});

test("budget: the accountant prepares it, an owner approves it; warnings stay off until levels are set", async ({ browser }) => {
  const a = creds().demo.accountant;
  const ctx = await browser.newContext({ viewport: { width: 768, height: 1024 } });
  const page = await ctx.newPage();
  await signIn(page, a.email, a.password);
  await typeOtp(page, await freshTotp(page, a.totpSecret, totpState));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("heading", { name: /Welcome/u })).toBeVisible();
  await page.goto(`/en${budgetUrl}`);
  await expect(page.getByRole("heading", { name: "Site budget" })).toBeVisible();
  await page.getByRole("button", { name: "Prepare the budget" }).click();
  await page.getByLabel("From date").fill("2026-04-01");
  await page.getByLabel("MAT · Material").fill("500000");
  await page.getByLabel("LAB · Labour").fill("300000");
  await shot(page, "24-budget-prepare-en-768");
  await page.getByRole("button", { name: "Send for approval" }).click();
  await expect(page.getByText("Waiting for approval").filter({ visible: true }).first()).toBeVisible();
  // The accountant cannot approve budgets.
  await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await ctx.close();

  const octx = await browser.newContext({ storageState: ownerState, viewport: { width: 1280, height: 860 } });
  const op = await octx.newPage();
  await op.goto(`/en${budgetUrl}`);
  await op.getByRole("button", { name: "Approve" }).click();
  await op.getByRole("alertdialog", { name: "Approve this budget?" }).getByRole("button", { name: "Approve" }).click();
  await expect(op.getByText("Budget approved.")).toBeVisible();
  await expect(op.getByText("₹8,00,000.00").first()).toBeVisible();
  // Spent comes from recorded entries only (2 × ₹2,500 labour); the supervisor's drafts do not count.
  await expect(op.getByText("₹5,000.00").first()).toBeVisible();
  // The suggested 80 % / 100 % are shown as suggestions only.
  await expect(op.getByText(/No warning levels set/u)).toBeVisible();
  await shot(op, "25-budget-approved-en-1280");
  await octx.close();
});

test("quick entry, categories and budget fit phone, tablet and desktop in Gujarati and English, light and dark", async ({ browser }) => {
  const views = [
    { w: 360, h: 780, locale: "gu", theme: "dark", state: supervisorState, who: "supervisor" },
    { w: 768, h: 1024, locale: "gu", theme: "light", state: ownerState, who: "owner" },
    { w: 1280, h: 860, locale: "en", theme: "dark", state: ownerState, who: "owner" },
  ] as const;
  for (const v of views) {
    const ctx = await browser.newContext({ storageState: v.state, colorScheme: v.theme, viewport: { width: v.w, height: v.h } });
    const page = await ctx.newPage();
    await page.goto(`/${v.locale}/entries/quick?kind=OUT`);
    await shot(page, `26-quick-${v.who}-${v.locale}-${v.theme}-${v.w}`);
    if (v.who === "supervisor") expect(await page.locator("main").innerText()).not.toMatch(BANNED_GU);
    if (v.who === "owner") {
      await page.goto(`/${v.locale}/settings/categories`);
      await shot(page, `27-categories-${v.locale}-${v.theme}-${v.w}`);
      await page.goto(`/${v.locale}${budgetUrl}`);
      await shot(page, `28-budget-${v.locale}-${v.theme}-${v.w}`);
    }
    await ctx.close();
  }
});

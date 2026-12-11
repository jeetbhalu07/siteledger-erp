/**
 * Phase 1 accounting journeys on the SYNTHETIC "Demo Builders (test)" organization (seed-e2e.ts). Its business type,
 * "CA approval" and policies are test fixtures; the first contractor's real organization stays undecided (phase1.spec.ts).
 * Covers quick entry, cash & bank balances, reports and reconciliation, undo with step-up, month lock/reopen,
 * old-record staging, and a data-entry user in the simple view. Screenshots go to docs/screenshots/phase-1/.
 */
import { mkdirSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { creds, freshTotp, signIn, typeOtp } from "./helpers";

const OUT = "docs/screenshots/phase-1";
const BANNED = /\b(debit|credit|journal|ledger|voucher|Dr|Cr)\b/iu;
test.describe.configure({ mode: "serial" });
test.setTimeout(300_000);

let accountantState: Awaited<ReturnType<Awaited<ReturnType<Browser["newContext"]>>["storageState"]>>;
const totpState: { code?: string } = {};

async function shot(page: Page, name: string) {
  await page.waitForLoadState("networkidle");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `horizontal overflow on ${name}`).toBeLessThanOrEqual(1);
  // Next keeps recently visited routes mounted but hidden; only the visible page counts.
  await expect(page.locator("h1").filter({ visible: true })).toHaveCount(1);
  await page.screenshot({ path: `${OUT}/${name}.jpg`, type: "jpeg", quality: 70, fullPage: true });
}

async function pick(page: Page, label: string, option: string) {
  const open = page.locator('[data-slot="popover-content"][data-state="open"]');
  // A click while the previous picker is still closing is taken as an "outside click" and opens nothing:
  // wait until no picker is open, then open this one, and retry the opening click only if no picker appeared.
  await expect(open).toHaveCount(0);
  await expect(async () => {
    if ((await open.count()) === 0) await page.getByRole("combobox", { name: label, exact: true }).click();
    await expect(open).toHaveCount(1, { timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  await open.getByRole("option", { name: option }).click();
  await expect(open).toHaveCount(0);
}

/**
 * Waits for either the success message or the "Confirm it's you" dialog (step-up, asked when the last password
 * check is not recent), answers the dialog if it appears, then expects the success message.
 */
async function finishWithStepUp(page: Page, success: string, password: string, secret: string) {
  const dialog = page.getByRole("dialog", { name: "Confirm it's you" });
  const done = page.getByText(success);
  await expect(dialog.or(done).first()).toBeVisible();
  if (await dialog.isVisible()) {
    await dialog.getByLabel("Password").fill(password);
    const code = dialog.getByLabel("Verification code");
    if (await code.count()) await code.fill(await freshTotp(page, secret, totpState));
    await dialog.getByRole("button", { name: "Continue" }).click();
    await expect(dialog).toBeHidden();
  }
  await expect(done).toBeVisible();
}

test("accountant records money in, money out and a transfer; balances and reports agree", async ({ browser }) => {
  mkdirSync(OUT, { recursive: true });
  const a = creds().demo.accountant;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await ctx.newPage();
  await signIn(page, a.email, a.password);
  await typeOtp(page, await freshTotp(page, a.totpSecret, totpState));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("heading", { name: /Welcome/u })).toBeVisible();

  // Money received.
  await page.goto("/en/entries/new?intent=MONEY_IN");
  await page.getByLabel("Amount").filter({ visible: true }).fill("25000");
  await pick(page, "Received in", "Cash – office");
  await pick(page, "Received for", "Other income");
  await page.getByLabel(/From whom/u).fill("Test Client");
  await expect(page.getByText("₹25,000.00 received in")).toBeVisible();
  await shot(page, "20-entry-money-in-advanced-en-1280");
  await page.getByRole("button", { name: "Record" }).click();
  await expect(page.getByText("Entry recorded.")).toBeVisible();
  // The form is ready for the next entry; a second click cannot repeat the same entry (new form key).
  await expect(page.getByLabel("Amount").filter({ visible: true })).toHaveValue("");

  // Money paid.
  await page.goto("/en/entries/new?intent=MONEY_OUT");
  await page.getByLabel("Amount").filter({ visible: true }).fill("1200.50");
  if (!(await page.getByRole("combobox", { name: "Paid from" }).textContent())?.includes("Cash – office")) await pick(page, "Paid from", "Cash – office");
  await pick(page, "Paid for", "Site miscellaneous");
  await page.getByRole("button", { name: "Record" }).click();
  await expect(page.getByText("Entry recorded.")).toBeVisible();

  // Cash deposited in the bank.
  await page.goto("/en/entries/new?intent=TRANSFER");
  await page.getByLabel("Amount").filter({ visible: true }).fill("10000");
  await pick(page, "From", "Cash – office");
  await pick(page, "To", "Demo Bank");
  await page.getByRole("button", { name: "Record" }).click();
  await expect(page.getByText("Entry recorded.")).toBeVisible();

  // Balances come from the recorded entries only.
  await page.goto("/en/money");
  await expect(page.getByText("₹13,799.50").first()).toBeVisible();
  await expect(page.getByText("₹10,000.00").first()).toBeVisible();
  await expect(page.getByText("₹23,799.50").first()).toBeVisible();
  await shot(page, "21-cash-bank-en-1280");

  // Reports: trial balance agrees and every reconciliation check passes.
  await page.goto("/en/reports");
  await expect(page.getByText(/— passed/u)).toHaveCount(6);
  await shot(page, "22-reports-checks-en-1280");
  await page.goto("/en/reports/trial-balance");
  await expect(page.getByText("Debits equal credits")).toBeVisible();
  await shot(page, "23-trial-balance-en-1280");
  await page.goto("/en/reports/cash-book");
  await expect(page.getByText("₹13,799.50").first()).toBeVisible();
  await page.goto("/en/reports/journal");
  await expect(page.getByRole("cell", { name: "Site miscellaneous" })).toBeVisible();

  // Entries list and an advanced detail with its lines.
  await page.goto("/en/entries");
  await expect(page.getByRole("cell", { name: "Move money between accounts" })).toBeVisible();
  await shot(page, "24-entries-list-en-1280");
  await page.getByRole("link", { name: /^CV\// }).click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText("Recorded").first()).toBeVisible();

  // Undo the transfer: reason + date, and a fresh password check.
  await page.getByRole("button", { name: "Undo" }).click();
  const dialog = page.getByRole("dialog", { name: "Undo this entry?" });
  await dialog.getByLabel("Reason").fill("Deposit slip was for another day");
  await dialog.getByRole("button", { name: "Undo" }).click();
  await finishWithStepUp(page, "Entry undone.", a.password, a.totpSecret);
  await expect(page.getByText("Undone").first()).toBeVisible();
  await shot(page, "25-entry-undone-en-1280");
  await page.goto("/en/money");
  await expect(page.getByText("₹23,799.50").first()).toBeVisible(); // total unchanged
  await expect(page.getByText("₹0.00").first()).toBeVisible(); // bank back to zero

  // Accounts: tree, built-in accounts protected, history link.
  await page.goto("/en/accounts");
  await page.getByRole("searchbox").fill("cash");
  await expect(page.getByRole("link", { name: "Cash – office" })).toBeVisible();
  await shot(page, "26-accounts-en-1280");
  await page.getByRole("link", { name: "Cash – office" }).click();
  await expect(page.getByText("Balance at start")).toBeVisible();

  accountantState = await ctx.storageState();
  await ctx.close();
});

test("accountant locks and reopens a month; reopening needs a reason", async ({ browser }) => {
  const a = creds().demo.accountant;
  const ctx = await browser.newContext({ storageState: accountantState, viewport: { width: 1280, height: 860 } });
  const page = await ctx.newPage();
  await page.goto("/en/periods");
  // The month row itself: toasts and history entries are list items that also mention "April 2026".
  const april = page.getByRole("listitem").filter({ hasText: "April 2026" }).filter({ has: page.getByRole("button", { name: /^(Lock|Reopen)$/u }) });
  await april.getByRole("button", { name: "Lock" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Lock" }).click();
  await expect(page.getByText("April 2026 locked.")).toBeVisible();
  await expect(april.getByText("Locked", { exact: true })).toBeVisible();
  await april.getByRole("button", { name: "Reopen" }).click();
  const dialog = page.getByRole("dialog", { name: /Reopen April 2026/u });
  await dialog.getByLabel("Reason").fill("Missing site bill");
  await dialog.getByRole("button", { name: "Reopen" }).click();
  await finishWithStepUp(page, "April 2026 reopened.", a.password, a.totpSecret);
  await expect(page.getByText("Missing site bill")).toBeVisible();
  await shot(page, "27-months-en-1280");
  await ctx.close();
});

test("old records: a CSV is staged and checked, and cannot be recorded without approval and the migration plan", async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: accountantState, viewport: { width: 1280, height: 860 } });
  const page = await ctx.newPage();
  await page.goto("/en/imports");
  await page.getByLabel("What is in it").selectOption("OPENING_BALANCES");
  await page.getByLabel("Balances as on").fill("2026-04-01");
  const csv = "account_code,debit,credit,narration\r\n1101,5000.00,,Cash in hand\r\n4201,,5000.00,=1+1\r\n9999,10.00,,Unknown code\r\n";
  await page.getByLabel("File").setInputFiles({ name: "opening.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: "Upload and check" }).click();
  await expect(page).toHaveURL(/\/en\/imports\/[0-9a-f-]{36}/u);
  await expect(page.getByText("Checked").first()).toBeVisible();
  await expect(page.getByRole("cell", { name: "=1+1" })).toBeVisible(); // kept as text, never run
  await expect(page.getByText(/Fix the problem rows/u)).toBeVisible();
  await expect(page.getByRole("button", { name: "Record opening balances" })).toHaveCount(0);
  await shot(page, "28-import-batch-en-1280");
  await ctx.close();
});

test("mobile and Gujarati: quick entry fits a 360 px phone in light and dark", async ({ browser }) => {
  for (const v of [{ locale: "gu", theme: "light" }, { locale: "en", theme: "dark" }] as const) {
    const ctx = await browser.newContext({ storageState: accountantState, colorScheme: v.theme, viewport: { width: 360, height: 780 } });
    const page = await ctx.newPage();
    await page.goto(`/${v.locale}/entries/new?intent=MONEY_OUT`);
    await expect(page.locator("html")).toHaveAttribute("lang", v.locale);
    await shot(page, `29-entry-money-out-${v.locale}-${v.theme}-360`);
    await page.goto(`/${v.locale}/money`);
    await shot(page, `30-cash-bank-${v.locale}-${v.theme}-360`);
    await page.goto(`/${v.locale}/reports/cash-book`);
    await shot(page, `31-cash-book-${v.locale}-${v.theme}-360`);
    await ctx.close();
  }
});

test("tablet: accounting screens fit 768 px in Gujarati dark and English light", async ({ browser }) => {
  for (const v of [{ locale: "gu", theme: "dark" }, { locale: "en", theme: "light" }] as const) {
    const ctx = await browser.newContext({ storageState: accountantState, colorScheme: v.theme, viewport: { width: 768, height: 1024 } });
    const page = await ctx.newPage();
    for (const [path, name] of [["entries", "entries"], ["money", "cash-bank"], ["reports", "reports"], ["reports/trial-balance", "trial-balance"], ["accounts", "accounts"], ["periods", "months"]] as const) {
      await page.goto(`/${v.locale}/${path}`);
      await shot(page, `33-${name}-${v.locale}-${v.theme}-768`);
    }
    await ctx.close();
  }
});

/**
 * Times the common quick entry (money out: amount, what for, record) on a 360 px phone. Playwright adds no human
 * thinking or typing time, so this is the system's share only (page load + save round trip). It is NOT a usability
 * measurement of the 10–15 s target; that needs real users (docs/PHASE-1-COMPLETION-REPORT.md §7).
 */
test("quick entry: system time for a money-out entry on a phone", async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: accountantState, viewport: { width: 360, height: 780 } });
  const page = await ctx.newPage();
  const runs: number[] = [];
  for (let i = 0; i < 3; i++) {
    const t0 = Date.now();
    await page.goto("/en/entries/new?intent=MONEY_OUT");
    // Visible field only: Next.js can keep the previous visit of this same route as a hidden copy for a moment.
    await expect(page.getByLabel("Amount").filter({ visible: true })).toBeFocused();
    await page.keyboard.type(`${10 + i}.25`);
    if (!(await page.getByRole("combobox", { name: "Paid from" }).textContent())?.includes("Cash – office")) await pick(page, "Paid from", "Cash – office");
    await pick(page, "Paid for", "Site miscellaneous");
    await page.getByRole("button", { name: "Record" }).click();
    await expect(page.getByText("Entry recorded.")).toBeVisible();
    runs.push(Date.now() - t0);
  }
  console.log(`[quick-entry] system time per entry (ms): ${runs.join(", ")}`);
  for (const r of runs) expect(r).toBeLessThan(10_000);
  await ctx.close();
});

test("data-entry user: simple view, drafts only, no reports, no accounting words", async ({ browser }) => {
  const c = creds().demo.clerk;
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 } });
  const page = await ctx.newPage();
  await signIn(page, c.email, c.password);
  await expect(page.getByRole("heading", { name: /Welcome/u })).toBeVisible();
  await page.goto("/en/entries/new?intent=MONEY_OUT");
  // A hidden copy of the previous route can still be in the page while navigating: check the visible one.
  await expect(page.getByText(/You can save drafts/u).filter({ visible: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Record" })).toHaveCount(0);
  await page.getByLabel("Amount").filter({ visible: true }).fill("350");
  await pick(page, "Paid from", "Cash – office");
  await pick(page, "Paid for", "Site miscellaneous");
  expect(await page.locator("main").innerText()).not.toMatch(BANNED);
  await shot(page, "32-entry-draft-only-en-360");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved.")).toBeVisible();
  await page.goto("/en/entries");
  await expect(page.getByText("Draft").filter({ visible: true }).first()).toBeVisible();
  expect(await page.locator("main").innerText()).not.toMatch(BANNED);
  await page.goto("/en/reports");
  await expect(page.getByText("Page not found")).toBeVisible();
  await page.goto("/en/imports");
  await expect(page.getByText("Page not found")).toBeVisible();
  await ctx.close();
});

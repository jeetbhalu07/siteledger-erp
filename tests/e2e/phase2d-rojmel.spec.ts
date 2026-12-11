/**
 * Phase 2 Package 4 journeys on the SYNTHETIC "Demo Builders (test)" organization (seed-e2e.ts): the owner gives a
 * supervisor their own cash account and hands over cash (a move between own accounts, not spending), the supervisor
 * sees only that cash on the Daily Rojmel and counts it at day end with a SYNTHETIC shortage (recorded only, N9),
 * another supervisor sees none of it, and the accountant reviews the count. Amounts are synthetic test data.
 * Screenshots go to docs/screenshots/phase-2/.
 */
import { mkdirSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { creds, freshTotp, signIn, typeOtp } from "./helpers";

const OUT = "docs/screenshots/phase-2";
const BANNED = /\b(debit|credit|journal|ledger|voucher|Dr|Cr)\b/iu;
const BANNED_GU = /ડેબિટ|ક્રેડિટ|જર્નલ|લેજર|વાઉચર|ખાતાવહી/u;
const CUSTODY = "Cash with Mahesh (synthetic)";
const SHORT_REASON = "Synthetic test: ten rupees short after tea expenses";
test.describe.configure({ mode: "serial" });
test.setTimeout(300_000);

type State = Awaited<ReturnType<Awaited<ReturnType<Browser["newContext"]>>["storageState"]>>;
let ownerState: State;
let supervisorState: State;
const totpState: { code?: string } = {};

async function shot(page: Page, name: string) {
  await page.waitForLoadState("networkidle");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `horizontal overflow on ${name}`).toBeLessThanOrEqual(1);
  await expect(page.locator("h1").filter({ visible: true })).toHaveCount(1);
  await page.screenshot({ path: `${OUT}/${name}.jpg`, type: "jpeg", quality: 70, fullPage: true });
}

async function selectByText(scope: Page | ReturnType<Page["getByRole"]>, label: string, text: string) {
  const sel = scope.getByLabel(label, { exact: true }).filter({ visible: true });
  const value = await sel.locator("option", { hasText: text }).first().getAttribute("value");
  await sel.selectOption(value!);
}

const card = (page: Page, name: string) => page.locator("li").filter({ has: page.getByText(name, { exact: true }) });

test("owner gives a supervisor their own cash and hands over cash: a move, not spending", async ({ browser }) => {
  mkdirSync(OUT, { recursive: true });
  const o = creds().demo.owner;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await ctx.newPage();
  await signIn(page, o.email, o.password);
  await typeOtp(page, await freshTotp(page, o.totpSecret, totpState));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("heading", { name: /Welcome/u })).toBeVisible();
  ownerState = await ctx.storageState();

  await page.getByRole("link", { name: "Daily Rojmel" }).first().click();
  await expect(page.getByRole("heading", { name: "Daily Rojmel" })).toBeVisible();
  await page.getByRole("link", { name: "Supervisor cash" }).click();
  await expect(page.getByRole("heading", { name: "Supervisor cash" })).toBeVisible();
  await expect(page.getByText("No supervisor cash accounts yet.")).toBeVisible();
  await page.getByRole("button", { name: "Add supervisor cash" }).click();
  const d = page.getByRole("dialog", { name: "Add supervisor cash" });
  await selectByText(d, "Held by", "Mahesh Patel");
  await d.getByLabel("Name", { exact: true }).fill(CUSTODY);
  await d.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText("Supervisor cash added.")).toBeVisible();
  await expect(d).toBeHidden();

  // Give cash: a transfer from the office cash, pre-filled with the supervisor's account.
  await card(page, CUSTODY).getByRole("link", { name: "Give cash" }).click();
  await expect(page.getByRole("heading", { name: "Quick entry" })).toBeVisible();
  await selectByText(page, "From", "Cash – office");
  await expect(page.getByLabel("To", { exact: true }).filter({ visible: true }).locator("option:checked")).toHaveText(new RegExp(CUSTODY.replace(/[()]/gu, "\\$&"), "u"));
  await page.getByLabel("Amount").filter({ visible: true }).fill("5000");
  await page.getByRole("button", { name: "Record" }).click();
  await expect(page.getByText("Entry recorded.")).toBeVisible();

  await page.goto("/en/rojmel/custody");
  const c = card(page, CUSTODY);
  await expect(c.getByText("Given by the office")).toBeVisible();
  await expect(c.getByText("₹5,000.00").first()).toBeVisible();
  await shot(page, "41-custody-en-1280");

  await page.goto("/en/rojmel");
  await expect(page.getByRole("heading", { name: "Moves between own accounts" })).toBeVisible();
  await expect(page.getByText("Moved out to own accounts").first()).toBeVisible();
  expect(await page.locator("main").innerText()).not.toMatch(BANNED);
  await shot(page, "42-rojmel-en-1280");
  await ctx.close();
});

test("supervisor on a phone sees only their own cash and counts it; a shortage is recorded, nothing is adjusted", async ({ browser }) => {
  const s = creds().demo.supervisor;
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 } });
  const page = await ctx.newPage();
  await signIn(page, s.email, s.password);
  await expect(page.getByRole("heading", { name: /Welcome/u })).toBeVisible();
  supervisorState = await ctx.storageState();

  await page.goto("/en/rojmel");
  await expect(page.getByRole("heading", { name: "Daily Rojmel" })).toBeVisible();
  await expect(page.locator("main span").filter({ hasText: CUSTODY }).first()).toBeVisible();
  // Not offered anywhere on the page, not even in the account filter.
  await expect(page.getByText("Cash – office", { exact: true })).toHaveCount(0);
  expect(await page.locator("main").innerText()).not.toMatch(BANNED);

  await page.getByRole("button", { name: "Count cash" }).click();
  const d = page.getByRole("dialog", { name: `Count cash: ${CUSTODY}` });
  await expect(d.getByText("₹5,000.00")).toBeVisible();
  await d.getByLabel("Counted cash").fill("4990");
  await expect(d.getByText(/The counted cash is different from the expected cash/u)).toBeVisible();
  await shot(page, "43-rojmel-count-en-360");
  // A difference needs an explanation.
  await d.getByRole("button", { name: "Save count" }).click();
  await expect(d.getByText("The counted cash differs from the expected cash. Write what happened.")).toBeVisible();
  await d.getByLabel("What happened").fill(SHORT_REASON);
  await d.getByRole("button", { name: "Save count" }).click();
  await expect(page.getByText("Cash count saved.")).toBeVisible();
  await expect(d).toBeHidden();
  await expect(page.getByText("Counted, review due")).toBeVisible();
  // Recorded only: the expected cash is unchanged.
  await expect(page.getByText("₹5,000.00").first()).toBeVisible();

  await page.getByRole("link", { name: "Cash counts" }).click();
  await expect(page.getByRole("heading", { name: "Cash counts" })).toBeVisible();
  await expect(page.getByText(SHORT_REASON)).toBeVisible();
  await expect(page.getByText(/₹10\.00/u).first()).toBeVisible();
  // Supervisors count; they do not review.
  await expect(page.getByRole("button", { name: "Mark reviewed" })).toHaveCount(0);
  await ctx.close();

  // Another supervisor sees none of this cash.
  const other = creds().demo.otherSupervisor;
  const octx = await browser.newContext({ viewport: { width: 360, height: 780 } });
  const op = await octx.newPage();
  await signIn(op, other.email, other.password);
  await expect(op.getByRole("heading", { name: /Welcome/u })).toBeVisible();
  await op.goto("/en/rojmel");
  // Scoped to the page content: while streaming, the message can briefly exist twice in the document.
  await expect(op.locator("main").getByText("You do not hold any business cash.").filter({ visible: true })).toBeVisible();
  await expect(op.getByText(CUSTODY)).toHaveCount(0);
  await op.goto("/en/rojmel/closes");
  await expect(op.getByText(SHORT_REASON)).toHaveCount(0);
  await octx.close();
});

test("accountant reviews the count; the shortage stays recorded as it is", async ({ browser }) => {
  const a = creds().demo.accountant;
  const ctx = await browser.newContext({ viewport: { width: 768, height: 1024 } });
  const page = await ctx.newPage();
  await signIn(page, a.email, a.password);
  await typeOtp(page, await freshTotp(page, a.totpSecret, totpState));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("heading", { name: /Welcome/u })).toBeVisible();
  await page.goto("/en/rojmel/closes");
  const row = page.locator("li").filter({ hasText: SHORT_REASON });
  await expect(row.getByText("Review due")).toBeVisible();
  await row.getByRole("button", { name: "Mark reviewed" }).click();
  await page.getByRole("alertdialog", { name: "Review this cash count?" }).getByRole("button", { name: "Mark reviewed" }).click();
  await expect(page.getByText("Cash count reviewed.")).toBeVisible();
  await expect(row.getByText("Reviewed", { exact: true })).toBeVisible();
  await expect(row.getByText(/Reviewed by Kiran Shah/u)).toBeVisible();
  await shot(page, "44-closes-en-768");
  await ctx.close();
});

test("Rojmel, supervisor cash and cash counts fit phone, tablet and desktop in Gujarati and English, light and dark", async ({ browser }) => {
  const views = [
    { w: 360, h: 780, locale: "gu", theme: "dark", state: supervisorState, who: "supervisor" },
    { w: 768, h: 1024, locale: "gu", theme: "light", state: ownerState, who: "owner" },
    { w: 1280, h: 860, locale: "en", theme: "dark", state: ownerState, who: "owner" },
  ] as const;
  for (const v of views) {
    const ctx = await browser.newContext({ storageState: v.state, colorScheme: v.theme, viewport: { width: v.w, height: v.h } });
    const page = await ctx.newPage();
    const pages = v.who === "supervisor"
      ? [["/rojmel", "45-rojmel"], ["/rojmel/closes", "46-closes"]] as const
      : [["/rojmel", "45-rojmel"], ["/rojmel/custody", "46-custody"], ["/rojmel/closes", "47-closes"]] as const;
    for (const [path, name] of pages) {
      await page.goto(`/${v.locale}${path}`);
      await shot(page, `${name}-${v.who === "supervisor" ? "supervisor-" : ""}${v.locale}-${v.theme}-${v.w}`);
      const text = await page.locator("main").innerText();
      expect(text).not.toMatch(v.locale === "gu" ? BANNED_GU : BANNED);
      if (v.locale === "gu") expect(text).toContain("રોકડ");
    }
    await ctx.close();
  }
});

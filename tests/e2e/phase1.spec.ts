/**
 * Phase 1 business setup journey (synthetic organization from seed-e2e.ts), recorded as the first contractor's real
 * situation: legal structure and GST "not decided yet", several draft owners, mixed record sources.
 * Checks that activation stays blocked, that a read-only user cannot open the wizard, and captures screenshots
 * (en/gu, 360 px and desktop, light/dark) into docs/screenshots/phase-1/.
 */
import { mkdirSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { creds, freshTotp, signIn, typeOtp } from "./helpers";

const OUT = "docs/screenshots/phase-1";
test.describe.configure({ mode: "serial" });
test.setTimeout(300_000);

let state: Awaited<ReturnType<Awaited<ReturnType<Browser["newContext"]>>["storageState"]>>;

async function noOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, "horizontal overflow").toBeLessThanOrEqual(1);
  await expect(page.locator("h1")).toHaveCount(1);
}

async function shot(page: Page, name: string) {
  await page.waitForLoadState("networkidle");
  await noOverflow(page);
  await page.screenshot({ path: `${OUT}/${name}.jpg`, type: "jpeg", quality: 70, fullPage: true });
}

test("admin records an undecided setup with several draft owners", async ({ browser }) => {
  mkdirSync(OUT, { recursive: true });
  const c = creds();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await ctx.newPage();
  await signIn(page, c.admin.email, c.admin.password);
  await typeOtp(page, await freshTotp(page, c.admin.totpSecret, {}));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("heading", { name: /Welcome/u })).toBeVisible();

  // Reachable from settings.
  await page.goto("/en/settings");
  await page.getByRole("link", { name: /Business setup/u }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Business setup" })).toBeVisible();
  await expect(page.getByTestId("setup-progress")).toContainText("of 7");

  // 1. Business details (resumable: saving moves on; the stepper keeps the state).
  await page.goto("/en/settings/business?step=profile");
  await page.getByLabel("Registered name").fill("Shree Ganesh Constructions (test)");
  await page.getByLabel(/^City/u).fill("Rajkot");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page).toHaveURL(/step=structure/u);

  // 2. Business type: not decided yet.
  await page.getByRole("radio", { name: "Not decided yet" }).check({ force: true });
  await expect(page.getByText(/not treated as any business type/u)).toBeVisible();
  await shot(page, "02-structure-undecided-en-1280");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page).toHaveURL(/step=owners/u);

  // 3. Several draft owners; role must stay "To be confirmed" while the type is undecided.
  for (const name of ["Test Owner One", "Test Owner Two", "Test Owner Three"]) {
    await page.getByRole("button", { name: "Add person" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Name", { exact: true }).fill(name);
    if (name.endsWith("One")) {
      await dialog.getByLabel(/^Agreed capital/u).fill("500000");
      await dialog.getByLabel(/^Ownership %/u).fill("40");
    }
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
  }
  await expect(page.getByRole("list", { name: "Owners and people" }).getByRole("listitem")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Confirm" })).toHaveCount(0); // cannot confirm until the type is decided
  await shot(page, "03-people-drafts-en-1280");

  // 4. GST: not decided yet.
  await page.goto("/en/settings/business?step=gst");
  await page.getByRole("radio", { name: "Not decided yet" }).check({ force: true });
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page).toHaveURL(/step=year/u);

  // 7. Account list stays blocked.
  await page.goto("/en/settings/business?step=accounts");
  await expect(page.getByText("Decide the business type and GST status first.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Create account list" })).toHaveCount(0);

  // 8. Old records: register two of the mixed sources (no file uploaded, nothing imported).
  await page.goto("/en/settings/business?step=history");
  for (const [kind, name] of [["Excel file", "Office Excel sheets"], ["Handwritten books", "Site rojmel notebooks"]] as const) {
    await page.getByRole("button", { name: "Add a place" }).click();
    await page.getByLabel("Kind").click();
    await page.getByRole("option", { name: kind }).click();
    await page.getByLabel("Short name").fill(name);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(name)).toBeVisible();
  }
  await expect(page.getByText(/Not chosen yet/u)).toBeVisible();
  await shot(page, "08-old-records-en-1280");

  // 9. Review: activation blocked, decisions shown as open.
  await page.goto("/en/settings/business?step=review");
  await expect(page.getByText("Finish the steps marked as needed first.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Switch on accounts" })).toHaveCount(0);
  await expect(page.getByText("Waiting for CA review").first()).toBeVisible();
  await shot(page, "09-review-blocked-en-1280");

  state = await ctx.storageState();
  await ctx.close();
});

test("screens in Gujarati, mobile and dark mode", async ({ browser }) => {
  const variants = [
    { locale: "gu", theme: "light", width: 360, height: 780 },
    { locale: "en", theme: "dark", width: 360, height: 780 },
    { locale: "gu", theme: "dark", width: 1280, height: 860 },
    { locale: "en", theme: "light", width: 390, height: 844 },
  ] as const;
  for (const v of variants) {
    const ctx = await browser.newContext({ storageState: state, colorScheme: v.theme, viewport: { width: v.width, height: v.height } });
    const page = await ctx.newPage();
    for (const step of ["owners", "review", "structure"] as const) {
      await page.goto(`/${v.locale}/settings/business?step=${step}`);
      await expect(page.locator("html")).toHaveAttribute("lang", v.locale);
      await shot(page, `${step}-${v.locale}-${v.theme}-${v.width}`);
    }
    if (v.width === 360) {
      // Person dialog fits a small phone.
      await page.goto(`/${v.locale}/settings/business?step=owners`);
      await page.getByRole("button", { name: v.locale === "gu" ? "વ્યક્તિ ઉમેરો" : "Add person" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.waitForTimeout(400); // let the open animation finish before capturing
      await page.screenshot({ path: `${OUT}/person-dialog-${v.locale}-${v.theme}-360.jpg`, type: "jpeg", quality: 70 });
    }
    await ctx.close();
  }
});

test("a read-only user cannot open business setup and does not see it in settings", async ({ browser }) => {
  const c = creds();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await signIn(page, c.viewer.email, c.viewer.password);
  await expect(page.getByRole("heading", { name: /Welcome/u })).toBeVisible();
  await page.goto("/en/settings");
  await expect(page.getByRole("link", { name: /Business setup/u })).toHaveCount(0);
  // Pages the user may not open render "not found" (no hint that the page exists).
  await page.goto("/en/settings/business");
  await expect(page.getByText("Page not found")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Business setup" })).toHaveCount(0);
  await ctx.close();
});

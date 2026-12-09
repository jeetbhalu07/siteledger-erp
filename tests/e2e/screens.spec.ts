/**
 * UI review matrix: every Phase 0 screen at 360/390/768/1280/1440 px, English and Gujarati, light and dark.
 * Writes JPEG screenshots to docs/screenshots/phase-0/review/ and checks, on every capture:
 *   - no horizontal overflow (nothing wider than the viewport)
 *   - exactly one h1 and a valid <html lang>
 *   - no visible element smaller than 24 px tall is a button/link without an accessible name
 * Runs after phase0.spec.ts (same serial worker) and needs no extra data.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { creds, freshTotp, signIn, typeOtp } from "./helpers";

const OUT = "docs/screenshots/phase-0/review";
const WIDTHS = [360, 390, 768, 1280, 1440] as const;
const HEIGHT: Record<number, number> = { 360: 780, 390: 844, 768: 1024, 1280: 800, 1440: 900 };
type Variant = { locale: "en" | "gu"; theme: "light" | "dark"; widths: readonly number[] };
const VARIANTS: Variant[] = [
  { locale: "en", theme: "light", widths: WIDTHS },
  { locale: "gu", theme: "light", widths: [360, 1280] },
  { locale: "en", theme: "dark", widths: [360, 1280] },
  { locale: "gu", theme: "dark", widths: [390, 1440] },
];
const issues: string[] = [];
const secretMasks = (page: Page) => [page.locator("code"), page.locator("img[src^='data:image/svg']"), page.locator("ol.font-mono")];

async function capture(page: Page, name: string, v: Variant, width: number) {
  await page.setViewportSize({ width, height: HEIGHT[width]! });
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(150);
  const where = `${name} ${v.locale}/${v.theme}/${width}`;
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (overflow > 1) issues.push(`${where}: horizontal overflow ${overflow}px`);
  if ((await page.locator("h1").count()) !== 1) issues.push(`${where}: expected one h1, found ${await page.locator("h1").count()}`);
  expect(await page.locator("html").getAttribute("lang")).toBe(v.locale);
  const unnamed = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("button, a[href], [role=button]")]
      .filter((el) => el.offsetParent !== null && !(el.getAttribute("aria-label") || el.textContent?.trim() || el.getAttribute("title") || el.getAttribute("aria-labelledby")))
      .map((el) => el.outerHTML.slice(0, 80)),
  );
  for (const u of unnamed) issues.push(`${where}: control without accessible name: ${u}`);
  await page.screenshot({ path: `${OUT}/${name}-${v.locale}-${v.theme}-${width}.jpg`, type: "jpeg", quality: 70, fullPage: true, mask: secretMasks(page) });
}

test.describe.configure({ mode: "serial" });
test.setTimeout(600_000);

test("signed-out screens", async ({ browser }) => {
  mkdirSync(OUT, { recursive: true });
  for (const v of VARIANTS) {
    const ctx = await browser.newContext({ colorScheme: v.theme });
    const page = await ctx.newPage();
    await page.goto(`/${v.locale}/login`);
    for (const w of v.widths) await capture(page, "login", v, w);
    await ctx.close();
  }
});

test("signed-in screens", async ({ browser }) => {
  const c = creds();
  const ctx0 = await browser.newContext();
  const login = await ctx0.newPage();
  await signIn(login, c.admin.email, c.admin.password);
  await typeOtp(login, await freshTotp(login, c.admin.totpSecret, {}));
  await login.getByRole("button", { name: "Verify" }).click();
  await expect(login.getByRole("heading", { name: /Welcome/u })).toBeVisible();
  // Advanced mode: the audit log is an advanced-only screen.
  await login.getByRole("button", { name: "My account" }).click();
  await login.getByRole("menuitem", { name: "View mode" }).hover();
  await login.getByRole("menuitemradio", { name: /Advanced/u }).click();
  await login.waitForTimeout(800);
  await login.goto("/en/settings/users");
  const memberHref = await login.locator("a[href*='/settings/users/']").first().getAttribute("href");
  const memberPath = memberHref!.replace(/^\/(en|gu)/u, "");
  const state = await ctx0.storageState();
  await ctx0.close();

  const screens: [string, string][] = [
    ["dashboard", ""],
    ["organization", "/settings/organization"],
    ["users", "/settings/users"],
    ["user-detail", memberPath],
    ["security", "/account/security"],
    ["audit", "/settings/audit"],
    ["system", "/settings/system"],
  ];
  for (const v of VARIANTS) {
    const ctx = await browser.newContext({ colorScheme: v.theme, storageState: state });
    const page = await ctx.newPage();
    for (const [name, path] of screens) {
      await page.goto(`/${v.locale}${path}`);
      await expect(page.locator("h1")).toBeVisible();
      for (const w of v.widths) await capture(page, name, v, w);
    }
    // Command palette (desktop shortcut) and mobile navigation (bottom bar + quick actions)
    await page.goto(`/${v.locale}`);
    for (const w of v.widths.filter((x) => x >= 768)) {
      await page.setViewportSize({ width: w, height: HEIGHT[w]! });
      await page.locator("button:has(kbd)").first().click();
      await expect(page.locator("[cmdk-input]")).toBeVisible();
      await page.screenshot({ path: `${OUT}/command-palette-${v.locale}-${v.theme}-${w}.jpg`, type: "jpeg", quality: 70 });
      await page.keyboard.press("Escape");
    }
    for (const w of v.widths.filter((x) => x < 768)) {
      await page.setViewportSize({ width: w, height: HEIGHT[w]! });
      const more = page.getByRole("navigation").last().getByRole("button").last();
      await more.click();
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${OUT}/mobile-nav-open-${v.locale}-${v.theme}-${w}.jpg`, type: "jpeg", quality: 70 });
      await page.keyboard.press("Escape");
    }
    await ctx.close();
  }
  writeFileSync(`${OUT}/_checks.txt`, issues.length ? issues.join("\n") + "\n" : "no issues found\n");
  expect(issues, issues.join("\n")).toEqual([]);
});

import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { creds, freshTotp, signIn, totpNow, typeOtp } from "./helpers";

const SHOTS = "docs/screenshots/phase-0";
const VIEWPORTS = { mobile: { width: 360, height: 780 }, tablet: { width: 768, height: 1024 }, desktop: { width: 1280, height: 800 } } as const;

/** Secrets (TOTP keys, QR codes, recovery codes) are masked in every committed screenshot. */
const secretMasks = (page: Page) => [page.locator("code"), page.locator("img[src^='data:image/svg']"), page.locator("ol.font-mono")];

async function shot(page: Page, name: string, viewport: keyof typeof VIEWPORTS = "desktop") {
  await page.setViewportSize(VIEWPORTS[viewport]);
  await page.waitForLoadState("networkidle");
  await page.screenshot({ path: `${SHOTS}/${name}-${VIEWPORTS[viewport].width}.png`, fullPage: true, mask: secretMasks(page) });
}

test.describe.configure({ mode: "serial" });

test("unauthenticated visitors are sent to sign-in; file and API routes refuse them", async ({ page, request }) => {
  await page.goto("/en/settings/users");
  await expect(page).toHaveURL(/\/en\/login$/u);
  await shot(page, "login", "mobile");
  await shot(page, "login", "desktop");
  expect((await request.get("/api/files/00000000-0000-4000-8000-000000000000")).status()).toBe(401);
  expect((await request.post("/api/files", { multipart: { purpose: "org-logo" } })).status()).toBe(403);
  const health = await request.get("/api/health");
  expect(health.status()).toBe(200);
  expect(await health.json()).toEqual({ status: "ok", database: true, storage: true, jobs: true });
});

test("wrong password shows a generic error", async ({ page }) => {
  const c = creds();
  await signIn(page, c.viewer.email, "definitely-not-it");
  await expect(page.getByText("Email or password is incorrect.")).toBeVisible();
});

test("first sign-in: change password, enrol 2FA, save recovery codes", async ({ page }) => {
  test.setTimeout(120_000);
  const c = creds();
  await page.setViewportSize(VIEWPORTS.mobile);
  await signIn(page, c.newcomer.email, c.newcomer.password);
  await expect(page).toHaveURL(/\/en\/setup$/u);
  await expect(page.getByText("Secure your account").first()).toBeVisible();
  await shot(page, "setup-password", "mobile");
  await shot(page, "setup-password", "desktop");
  await page.setViewportSize(VIEWPORTS.mobile);

  const newPassword = `New pass ${randomBytes(6).toString("hex")}`;
  await page.locator("#pw-current").fill(c.newcomer.password);
  await page.locator("#pw-next").fill(newPassword);
  await page.locator("#pw-confirm").fill(newPassword);
  await page.getByRole("button", { name: "Change password" }).click();

  await page.getByRole("button", { name: "Turn on" }).click();
  const secret = (await page.locator("code").first().innerText()).trim();
  expect(secret).toMatch(/^[A-Z2-7]{32}$/u);
  await shot(page, "setup-2fa", "mobile");
  await shot(page, "setup-2fa", "desktop");
  await page.setViewportSize(VIEWPORTS.mobile);
  await typeOtp(page, totpNow(secret));
  await page.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByText("Save your recovery codes")).toBeVisible();
  await expect(page.locator("ol.font-mono li")).toHaveCount(10);
  await shot(page, "setup-recovery-codes", "mobile");
  await page.getByLabel("I have saved these codes").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("link", { name: "Go to home" }).click();
  await expect(page.getByRole("heading", { name: /Welcome, Nikhil/u })).toBeVisible();
});

test("admin journey: 2FA sign-in, users, step-up, roles, audit, system, isolation", async ({ page }) => {
  test.setTimeout(180_000);
  const c = creds();
  const last: { code?: string } = {};
  await signIn(page, c.admin.email, c.admin.password);
  await expect(page.getByText("Two-step verification")).toBeVisible();
  await shot(page, "login-2fa", "mobile");
  await typeOtp(page, await freshTotp(page, c.admin.totpSecret, last));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("heading", { name: /Welcome, Asha/u })).toBeVisible();
  await shot(page, "home", "desktop");
  await shot(page, "home", "tablet");
  await shot(page, "home", "mobile");

  // Command palette
  await page.setViewportSize(VIEWPORTS.desktop);
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByPlaceholder("Search pages and people…").fill("vip");
  await expect(page.getByRole("option", { name: /Vipul Joshi/u })).toBeVisible();
  await shot(page, "command-palette", "desktop");
  await page.keyboard.press("Escape");

  // Users: list and create (with step-up confirmation)
  await page.goto("/en/settings/users");
  await expect(page.getByRole("heading", { name: "Users" })).toBeVisible();
  await shot(page, "users", "desktop");
  await shot(page, "users", "mobile");
  await page.setViewportSize(VIEWPORTS.desktop);
  await page.getByRole("button", { name: "Add user" }).click();
  const newName = `Ramesh Solanki ${randomBytes(2).toString("hex")}`;
  await page.locator("#cu-name").fill(newName);
  await page.locator("#cu-email").fill(`ramesh.${randomBytes(3).toString("hex")}@example.test`);
  await page.locator("#cu-phone").fill(`9${String(Date.now()).slice(-9)}`);
  await page.getByRole("dialog").getByText("Site Supervisor").click();
  await shot(page, "users-create", "desktop");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText("Confirm it's you")).toBeVisible();
  await page.locator("#stepup-password").fill(c.admin.password);
  await page.locator("#stepup-code").fill(await freshTotp(page, c.admin.totpSecret, last));
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Temporary password")).toBeVisible();
  await shot(page, "users-temp-password", "desktop");
  await page.getByRole("button", { name: "Close" }).first().click();
  await expect(page.getByRole("link", { name: new RegExp(newName, "u") })).toBeVisible();

  // User detail
  await page.getByRole("link", { name: new RegExp(newName, "u") }).click();
  await expect(page.getByRole("heading", { name: newName })).toBeVisible();
  await shot(page, "user-detail", "desktop");

  // Roles matrix
  await page.goto("/en/settings/roles");
  await expect(page.getByRole("heading", { name: "Roles & permissions" })).toBeVisible();
  await shot(page, "roles", "desktop");

  // Audit log is advanced-only (start from Simple: a reused database keeps the previous run's choice)
  await page.getByRole("button", { name: "My account" }).click();
  await page.getByRole("menuitem", { name: "View mode" }).hover();
  await page.getByRole("menuitemradio", { name: /Simple/u }).click();
  await page.waitForTimeout(800);
  await page.goto("/en/settings/audit");
  await expect(page.getByText("Page not found")).toBeVisible();
  await page.goto("/en");
  await page.getByRole("button", { name: "My account" }).click();
  await page.getByRole("menuitem", { name: "View mode" }).hover();
  await page.getByRole("menuitemradio", { name: /Advanced/u }).click();
  await page.waitForTimeout(800);
  await page.goto("/en/settings/audit");
  await expect(page.getByRole("heading", { name: "Audit log" })).toBeVisible();
  await page.getByRole("button", { name: "Check integrity" }).click();
  await expect(page.getByText(/Integrity verified/u)).toBeVisible();
  await shot(page, "audit", "desktop");

  // System status and organization
  await page.goto("/en/settings/system");
  await expect(page.getByRole("heading", { name: "System status" })).toBeVisible();
  await shot(page, "system", "desktop");
  await page.goto("/en/settings/organization");
  await expect(page.getByRole("heading", { name: "Organization" })).toBeVisible();
  await page.locator("#logo-file").setInputFiles({
    name: "logo.png",
    mimeType: "image/png",
    buffer: Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cf000000020001e221bc330000000049454e44ae426082", "hex"),
  });
  await expect(page.getByText("Organization updated.")).toBeVisible();
  await expect(page.getByRole("img", { name: "Logo" })).toBeVisible();
  await shot(page, "organization", "desktop");

  // Security page
  await page.goto("/en/account/security");
  await expect(page.getByRole("heading", { name: "Security" })).toBeVisible();
  await shot(page, "security", "mobile");

  // Another organization's record looks like a missing page.
  await page.goto(`/en/settings/users/${c.otherOrgMembershipId}`);
  await expect(page.getByText("Page not found")).toBeVisible();

  // Gujarati and dark theme
  await page.goto("/gu");
  await expect(page.getByRole("heading", { name: /સ્વાગત છે/u })).toBeVisible();
  await shot(page, "home-gu", "mobile");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/en");
  await shot(page, "home-dark", "desktop");
  await page.emulateMedia({ colorScheme: "light" });

  // Sign out
  await page.setViewportSize(VIEWPORTS.desktop);
  await page.getByRole("button", { name: "My account" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/en\/login$/u);
  await page.goto("/en");
  await expect(page).toHaveURL(/\/en\/login$/u);
});

test("read-only user sees no settings and cannot open them directly", async ({ page }) => {
  const c = creds();
  await signIn(page, c.viewer.email, c.viewer.password);
  await expect(page.getByRole("heading", { name: /Welcome, Vipul/u })).toBeVisible();
  await expect(page.getByRole("link", { name: "Users" })).toHaveCount(0);
  await shot(page, "home-readonly", "mobile");
  for (const path of ["/en/settings", "/en/settings/users", "/en/settings/organization", "/en/settings/system"]) {
    await page.goto(path);
    await expect(page.getByText("Page not found")).toBeVisible();
  }
});

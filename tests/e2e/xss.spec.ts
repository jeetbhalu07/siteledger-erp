import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { creds, freshTotp, signIn, typeOtp } from "./helpers";
import { XSS } from "./xss-payloads";

/**
 * Stored-XSS regression (security audit F-03): hostile markup saved as organisation and user names must render as
 * literal text everywhere it appears and must never execute. A second check proves the CSP itself blocks inline
 * event-handler attributes (`script-src-attr 'none'`), as defence in depth should escaping ever be bypassed.
 */

test.describe.configure({ mode: "serial" });

function watch(page: Page) {
  const problems: string[] = [];
  page.on("dialog", (d) => {
    problems.push(`dialog: ${d.message()}`);
    void d.dismiss();
  });
  page.on("console", (m) => {
    if (/Content Security Policy/iu.test(m.text())) problems.push(`csp: ${m.text()}`);
  });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  return problems;
}

async function expectInert(page: Page) {
  // Give any injected handler (img onerror, svg onload) the chance to fire.
  await page.waitForLoadState("networkidle");
  const state = await page.evaluate(() => ({
    flag: (window as unknown as { __xss?: unknown }).__xss ?? null,
    handlers: document.querySelectorAll("[onerror*='__xss'], [onload*='__xss']").length,
    // Next's RSC payload (`self.__next_f.push(...)`) legitimately carries page data, names included, as JSON
    // strings. It must hold them only in escaped form (`\u003c`), never as raw markup. Any other script
    // containing a payload means markup became executable.
    scripts: [...document.scripts]
      .map((s) => s.textContent ?? "")
      .filter((t) => t.includes("__xss"))
      .filter((t) => !t.startsWith("self.__next_f.push(") || /<(?:script|img|svg)\b/iu.test(t)).length,
  }));
  expect(state).toEqual({ flag: null, handlers: 0, scripts: 0 });
}

test("hostile names render as text and never execute", async ({ page }) => {
  test.setTimeout(120_000);
  const problems = watch(page);
  const x = creds().xss;
  const last: { code?: string } = {};

  await signIn(page, x.email, x.password);
  await typeOtp(page, await freshTotp(page, x.totpSecret, last));
  await page.getByRole("button", { name: "Verify" }).click();

  // Dashboard: greeting with the admin's name, organisation name in the shell.
  // The greeting uses the first word of the name, here the literal text "<svg".
  await expect(page.getByRole("heading", { name: "Welcome, <svg" })).toBeVisible();
  await expect(page.getByText(XSS.orgName).filter({ visible: true }).first()).toBeVisible();
  await expectInert(page);

  // Users list (table) and user details.
  await page.goto("/en/settings/users");
  await expect(page.getByText(XSS.memberName).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText(XSS.adminName).filter({ visible: true }).first()).toBeVisible();
  await expectInert(page);
  await page.goto(`/en/settings/users/${x.memberMembershipId}`);
  await expect(page.getByRole("heading", { name: XSS.memberName })).toBeVisible();
  await expectInert(page);

  // Users list as mobile cards.
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/en/settings/users");
  await expect(page.getByText(XSS.memberName).filter({ visible: true }).first()).toBeVisible();
  await expectInert(page);
  await page.setViewportSize({ width: 1280, height: 800 });

  // Command palette search results.
  await page.goto("/en");
  await page.locator("button:has(kbd)").first().click();
  await page.getByPlaceholder("Search pages and people…").fill("Probe");
  await expect(page.getByRole("option", { name: /Probe .*Member/u })).toBeVisible();
  await expectInert(page);
  await page.keyboard.press("Escape");

  // Typed through the real form → server action → list, toast and temporary-password dialog.
  await page.goto("/en/settings/users");
  await page.getByRole("button", { name: "Add user" }).click();
  await page.locator("#cu-name").fill(XSS.formName);
  await page.locator("#cu-email").fill(`probe.${randomBytes(3).toString("hex")}@example.test`);
  await page.locator("#cu-phone").fill(`8${String(Date.now()).slice(-9)}`);
  await page.getByRole("dialog").getByText("Site Supervisor").click();
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText("Confirm it's you")).toBeVisible();
  await page.locator("#stepup-password").fill(x.password);
  await page.locator("#stepup-code").fill(await freshTotp(page, x.totpSecret, last));
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Temporary password")).toBeVisible();
  await expect(page.getByText(XSS.formName).filter({ visible: true }).first()).toBeVisible();
  await expectInert(page);
  await page.getByRole("button", { name: "Close" }).first().click();
  await page.reload();
  await expect(page.getByText(XSS.formName).filter({ visible: true }).first()).toBeVisible();
  await expectInert(page);

  // Audit log (advanced view) shows the stored values from the creation event.
  await page.getByRole("button", { name: "My account" }).click();
  await page.getByRole("menuitem", { name: "View mode" }).hover();
  await page.getByRole("menuitemradio", { name: /Advanced/u }).click();
  await page.waitForTimeout(800);
  await page.goto("/en/settings/audit");
  await expect(page.getByRole("heading", { name: "Audit log" })).toBeVisible();
  await expectInert(page);

  expect(problems).toEqual([]);
});

test("the CSP blocks inline event handlers even if markup were injected", async ({ page }) => {
  const res = await page.goto("/en/login");
  const csp = res?.headers()["content-security-policy"] ?? "";
  expect(csp).toContain("script-src-attr 'none'");
  expect(csp).toContain("object-src 'none'");
  expect(csp).toContain("frame-ancestors 'none'");

  const violations: string[] = [];
  page.on("console", (m) => {
    if (/Content Security Policy/iu.test(m.text())) violations.push(m.text());
  });
  // Simulate an escaping bug: write raw markup into the live DOM. The browser must refuse the handler.
  const fired = await page.evaluate(async () => {
    const box = document.createElement("div");
    box.innerHTML = `<img src="data:," onerror="window.__xss='injected'"><img src="/does-not-exist.png" onerror="window.__xss='injected'">`;
    document.body.append(box);
    await new Promise((r) => setTimeout(r, 500));
    return (window as unknown as { __xss?: unknown }).__xss ?? null;
  });
  expect(fired).toBeNull();
  expect(violations.length).toBeGreaterThan(0);
});

import { readFileSync, writeFileSync } from "node:fs";
import { createHash, createHmac } from "node:crypto";
import { expect, type Page } from "@playwright/test";

export type E2ECreds = {
  admin: { email: string; password: string; totpSecret: string };
  newcomer: { email: string; password: string };
  viewer: { email: string; password: string };
  otherOrgMembershipId: string;
  demo: {
    accountant: { email: string; password: string; totpSecret: string }; clerk: { email: string; password: string };
    owner: { email: string; password: string; totpSecret: string }; supervisor: { email: string; password: string }; otherSupervisor: { email: string; password: string };
  };
  xss: { email: string; password: string; totpSecret: string; memberMembershipId: string };
};

export function creds(): E2ECreds {
  return JSON.parse(readFileSync(".secrets/e2e.json", "utf8")) as E2ECreds;
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32Decode(s: string) {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of s.replace(/=+$/u, "").toUpperCase()) {
    value = (value << 5) | ALPHABET.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** Independent RFC 6238 implementation (the test acts as the user's authenticator app). */
export function totpNow(secret: string, offsetSteps = 0) {
  const step = BigInt(Math.floor(Date.now() / 30_000) + offsetSteps);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(step);
  const h = createHmac("sha1", base32Decode(secret)).update(msg).digest();
  const o = h[h.length - 1]! & 0xf;
  const n = (h.readUInt32BE(o) & 0x7fffffff) % 1_000_000;
  return n.toString().padStart(6, "0");
}

/** Waits until a fresh TOTP step starts, so a code is never reused (the server blocks replays). */
/** Codes already used in earlier runs against the same database (E2E_REUSE_DB) are rejected as replays. */
const TOTP_STATE = ".secrets/e2e-totp-last.json";

function codesOnDisk(): Record<string, string> {
  try {
    return JSON.parse(readFileSync(TOTP_STATE, "utf8")) as Record<string, string>;
  } catch {
    return {};
  }
}

export async function freshTotp(page: Page, secret: string, lastUsed: { code?: string }) {
  const key = createHash("sha256").update(secret).digest("hex").slice(0, 16);
  // Per-secret memory across spec files: two specs may sign the same user in within one 30-second step.
  const previous = codesOnDisk()[key] ?? lastUsed.code;
  let code = totpNow(secret);
  while (code === previous) {
    await page.waitForTimeout(1000);
    code = totpNow(secret);
  }
  lastUsed.code = code;
  writeFileSync(TOTP_STATE, JSON.stringify({ ...codesOnDisk(), [key]: code }), { mode: 0o600 });
  return code;
}

export async function signIn(page: Page, email: string, password: string, locale = "en") {
  await page.goto(`/${locale}/login`);
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await page.locator("form button[type=submit]").click();
}

export async function typeOtp(page: Page, code: string) {
  await page.locator("input[data-input-otp]").first().fill(code);
}

export async function expectNoA11yBasics(page: Page) {
  // Every page has exactly one h1 and a language attribute.
  await expect(page.locator("h1")).toHaveCount(1);
  expect(await page.locator("html").getAttribute("lang")).toMatch(/^(en|gu)$/u);
}

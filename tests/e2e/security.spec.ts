import { expect, test } from "@playwright/test";

/** Security audit F-07: a cross-site server-action request is refused with 403 (not a 500 from Next.js). */
test("cross-origin server-action requests are refused with 403", async ({ request, baseURL }) => {
  const forged = await request.post("/en/login", {
    headers: { "next-action": "0000000000000000000000000000000000000000", origin: "https://attacker.example", "content-type": "text/plain" },
    data: "[]",
    maxRedirects: 0,
  });
  expect(forged.status()).toBe(403);

  const badOrigin = await request.post("/en/login", {
    headers: { "next-action": "0000000000000000000000000000000000000000", origin: "null", "content-type": "text/plain" },
    data: "[]",
    maxRedirects: 0,
  });
  expect(badOrigin.status()).toBe(403);

  // Same-origin requests pass the proxy (an unknown action id is then Next.js' concern, never a 403 from us).
  const same = await request.post("/en/login", {
    headers: { "next-action": "0000000000000000000000000000000000000000", origin: new URL(baseURL!).origin, "content-type": "text/plain" },
    data: "[]",
    maxRedirects: 0,
  });
  expect(same.status()).not.toBe(403);
});

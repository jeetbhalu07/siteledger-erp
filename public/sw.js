/*
 * SiteLedger service worker (Phase 2 Package 5, ADR-0035, ADR-0041).
 *
 * Caches only:
 *   - the public offline page (/en/offline, /gu/offline), fetched WITHOUT cookies so it can hold no personal data;
 *   - the content-hashed static files that page needs (/_next/static/...).
 * Never caches signed-in pages, server actions, RSC payloads, API, report, export or file responses.
 * Page navigations go to the network; only when the network fails is the offline page shown.
 * No background sync: entries are sent by the open app.
 */
const CACHE = "siteledger-offline-v1";
const LOCALES = ["en", "gu"];
const offlinePath = (l) => `/${l}/offline`;

async function warm() {
  const cache = await caches.open(CACHE);
  const keep = new Set();
  for (const l of LOCALES) {
    const res = await fetch(offlinePath(l), { credentials: "omit", cache: "no-store", redirect: "manual" });
    if (!res.ok || res.type === "opaqueredirect") continue;
    const html = await res.clone().text();
    await cache.put(offlinePath(l), res);
    keep.add(new URL(offlinePath(l), self.location.origin).href);
    for (const m of html.matchAll(/(?:src|href)="(\/_next\/static\/[^"?#]+)"/g)) keep.add(new URL(m[1], self.location.origin).href);
  }
  for (const href of keep) {
    if (href.includes("/_next/static/") && !(await cache.match(href))) {
      const r = await fetch(href, { credentials: "omit" }).catch(() => null);
      if (r && r.ok) await cache.put(href, r);
    }
  }
  // Drop files of older versions.
  for (const req of await cache.keys()) if (!keep.has(req.url)) await cache.delete(req);
}

self.addEventListener("install", (event) => {
  event.waitUntil(warm().catch(() => undefined));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("siteledger-") && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "warm") event.waitUntil(warm().catch(() => undefined));
});

function localeOf(pathname) {
  return LOCALES.find((l) => pathname === `/${l}` || pathname.startsWith(`/${l}/`)) || "en";
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith((async () => {
      const hit = await caches.match(req, { cacheName: CACHE, ignoreSearch: true });
      return hit || fetch(req);
    })());
    return;
  }

  if (req.mode === "navigate") {
    event.respondWith((async () => {
      try {
        return await fetch(req);
      } catch (e) {
        const cache = await caches.open(CACHE);
        const page = (await cache.match(offlinePath(localeOf(url.pathname)))) || (await cache.match(offlinePath("en")));
        if (page) return page;
        throw e;
      }
    })());
  }
  // Everything else is left to the network, untouched.
});

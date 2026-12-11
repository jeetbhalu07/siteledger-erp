# ADR-0041 — Offline entry: browser-storage threat model and sync guarantees

Status: Accepted (2026-12-11, Phase 2 Package 5). Implements ADR-0035 (offline quick-entry queue) and ADR-0013. Written before the implementation; updated with it.

## Scope
Quick entries only (money paid, money received, transfer), with bill photos. Offline items become **server-side drafts only** when sent. Nothing offline approves, records, posts or changes a balance, Rojmel, budget, profit or cash count. There is no second ledger: the server's draft path (`createDraft`, voucher service) is the only way in.

## Assets kept in the browser
| Asset | Where | Why it is needed | Minimisation |
|---|---|---|---|
| Queued entries (intent, amount, date, ids of category/site/party/account, note, labels for display) | IndexedDB `siteledger-offline`, store `items`, keyed by submission id and owner (user id + organization id) | the entry itself until the office has it | no balances, no reports, no other people's entries |
| Bill photos (already compressed and re-encoded in the browser, which drops camera metadata) | store `photos` | the bill must travel with the entry | deleted once the entry is sent; the server removes metadata again |
| Form options snapshot (categories, sites, parties, cash/bank accounts the user may use) | store `snapshots`, per owner, **only on a device the user marked as their own** | lets the app open an entry form with no connection | names and ids only; no amounts, PAN, bank details or balances |
| Owner marker (user id, organization id, display names, "own device" flag) | store `meta` | which queue the offline page may show | removed at sign-out |
| Offline page and static script/style files | Cache Storage (service worker) | the app can open with no connection | **no signed-in page, API, report, export or file response is ever cached** |

Never stored: passwords, one-time codes, MFA secrets, recovery codes, session cookies or tokens (the session cookie stays `HttpOnly`; scripts cannot read it), report data, other users' data.

## Threats and controls
1. **Another user of the same browser** (shared phone).
   - Queues are separated by user and organization. The app shows and sends only the queue of the signed-in user and organization (checked again by the server, below).
   - Sign-out with unsent entries asks first: send now, or delete them and sign out, or cancel. Nothing is deleted without that choice and nothing is left behind after "delete". The owner marker and form snapshot are removed at every sign-out.
   - With no connection the app shows queued entries and the offline form only if the user marked the device as their own. Otherwise the offline page only says that the device is offline.
   - **Residual risk:** after a session *expires* (no sign-out), the queue stays on the device until the same user signs in again (ADR-0035). Anyone who can open the browser's developer tools on that device can read it. IndexedDB is not encrypted by the app and namespacing is not a security boundary. Encrypting with a key kept in the same browser would not stop such a person, so the app does not claim it. Advice for shared phones: sign out after use, and do not mark the device as your own.
2. **Another organization or user on the server.**
   - Every item carries its owner. The sync action refuses an item whose owner is not the signed-in user and active organization (`offline_owner_mismatch`). Organization isolation remains RLS.
   - A submission id already used by another user is refused, not answered with their entry.
3. **Stale permissions.** Cached options are not authorization. At sync the server re-checks:
   - session, active organization, membership and organization status;
   - permission `voucher.create` and site access;
   - supervisor cash (holder only);
   - account, category and party status, category approval and direction;
   - the accounting period: a locked month refuses the draft;
   - the voucher schema, the existing decision gates and the duplicate warning.
   Approval rules and required bills apply when the draft is later sent for approval, exactly as for any draft. A refusal comes back with its reason and the item moves to "needs attention". The app never changes the date, account, site or amount to make it pass.
4. **Duplicates.**
   - Each entry has one submission id (`clientKey`) made when it is first saved. It is kept across retries, reloads, restarts and tabs.
   - The server takes an advisory lock on the id. A repeat returns the same draft, including after a success whose response was lost.
   - A repeat with different contents (fingerprint over intent, payload and photos) is refused (`voucher_key_conflict`).
   - Photos carry their own id, so a repeated upload returns the same file and links happen once, in the transaction that creates the draft.
   - Only one tab sends at a time (Web Locks where available). Without Web Locks the server's idempotency still prevents duplicates.
5. **Editing an item whose outcome is unknown.** If a send failed with no answer (network), the office may already have the draft. Such an item can be sent again but not edited. It can only be edited after a definite refusal. Deleting it warns that it may already have arrived.
6. **Tampered client.** The client is untrusted: the server re-validates everything above. The sync action only ever makes drafts, whatever the request says. It has the same-origin check of all server actions and is rate-limited per user.
7. **Service worker.**
   - Its scope is the site root, from `/sw.js` (same origin, CSP `worker-src 'self'`).
   - It caches only the public offline page and content-hashed static files.
   - Navigations are network-first. It falls back to the offline page only when the network fails, and never caches what it fetched.
   - It never stores API, server-action, RSC, report, export or file responses.
8. **Storage eviction and quota.**
   - The app asks the browser to keep its storage (`navigator.storage.persist()`), but browsers may refuse and may evict data under pressure or when site data is cleared.
   - Saving fails visibly when the device is full: the form keeps its contents and nothing is half-saved.
   - Unsent entries are counted on screen so the user knows what exists only on the device.
9. **Device loss.** Queued entries on a lost device are readable by whoever unlocks it and opens developer tools. Signing the user out elsewhere stops sending (the server refuses), but cannot erase the device. Unsent entries are lost with the device.

## Behaviour summary
| Event | Queue |
|---|---|
| Sign-out, nothing unsent | sent history, snapshot and owner marker removed |
| Sign-out with unsent entries | dialog: send now / delete and sign out / cancel |
| Session expired | kept; shown as "sign in to send"; sent only for the same user and organization |
| Switch organization | the other organization's queue is paused and hidden |
| Organization suspended or access removed | server refuses; items stay in "needs attention" (never dropped silently) |
| Browser without service worker or IndexedDB | offline saving is not offered; the online quick entry works as before |

## Limits stated to users and in reports
- Background sync is not used. Entries are sent while the app is open: on reconnect, at start, when the tab becomes visible, every half minute while items wait, and on "Send now".
- Real-device offline acceptance (installed PWA, HTTPS, flaky mobile networks) needs staging (C-7, deferred). Browser automation (Playwright offline emulation in Chrome) is not real-device acceptance.

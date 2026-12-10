# ADR-0035 — Offline quick-entry queue

Status: Accepted (2026-12-10, Phase 2). Refines ADR-0013.

## Decision
- **Scope.** Quick entries only: money in, money out, transfer. They are saved as **drafts** (or "send for approval" / "record" when the user chooses that) through the existing `saveEntryAction`. The server is authoritative: at sync time it re-checks the session, permissions, site assignment, accounting gates, approval rules, category approval, account usability and the locked month.
- **Queue.** IndexedDB, one store per user and organization. Each item holds:
  - `clientKey` (a UUID created once per entry, which is the existing idempotency key);
  - intent and payload; created-at; attempt count; last error.
  It holds no session token, password or report data, and only the ids and labels the form needs.
- **Sync.** On reconnect, on app start, and on a manual "send now", items are sent one at a time in creation order.
  - A network failure keeps the item and backs off.
  - A server rejection (validation, permission, locked month, closed gate, conflict) moves it to **"needs attention"** with the server's reason. It is never discarded silently, and its date or amount is never changed to force it through.
  - Resending the same `clientKey` returns the same entry (exactly-once).
  - Concurrent syncs from two tabs use a Web Lock, so one sender runs at a time.
- **Sign-out, session expiry, tenant switch, shared phones.**
  - Signing out asks first if items are unsent, then clears the queue.
  - Session expiry keeps the queue, which is sent only after the **same user** signs in to the **same organization**.
  - Switching organization pauses the other organization's queue.
  - On shared phones, people sign out after use (documented in the user guide).
- **Service worker.** Caches the app shell and the quick-entry route only, never API, report or file responses. Needs HTTPS except on localhost. Real-device verification waits for staging (C-7).
- **Status.** Offline drafts are **unposted** until the server accepts them, and the UI says so.

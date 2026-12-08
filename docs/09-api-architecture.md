# 09 — API Architecture

## 1. Surfaces
| Surface | Use |
|--------|-----|
| **Server Actions** | All form mutations from the app UI (create Rojmel entry, mark attendance, approve…) |
| **RSC data loaders** (`queries.ts`) | Page data read directly on the server; no client fetch needed |
| **Route handlers `/api/*`** | File presign, exports (PDF/Excel streams), CSV bank import, health check, future mobile/3rd-party clients |
| **Jobs (pg-boss)** | Recurring entries, reminders, materialized view refresh, backup verification |

No public API in v1. Route handlers are designed REST-style so a mobile app / Tally connector can use them later (versioned `/api/v1`).

## 2. Request pipeline (every mutation)
```
action(input)
  → requireSession()                     // 401 if none
  → Zod parse (shared schema)            // 422 with field errors
  → authorize(user, "module.action", {siteId})  // 403
  → withTx(async tx => {
        service.doThing(tx, input, ctx)  // business rules
        ledger.postVoucher(tx, ...)      // if money moves
        audit.log(tx, ...)
     })
  → revalidatePath(...)
  → return { ok: true, data } | { ok: false, error: { code, message, fieldErrors } }
```
- `ctx` carries `userId, roles, permissions, siteScope, requestId, locale, now (Asia/Kolkata)`.
- Errors are typed (`DomainError` codes: `PERIOD_LOCKED`, `SITE_CLOSED`, `INSUFFICIENT_STOCK`, `UNBALANCED_ENTRY`, `APPROVAL_REQUIRED`, `VERSION_CONFLICT`, `DUPLICATE_BILL`…) and translated in UI.

## 3. Conventions
- Inputs: money as **strings** (`"12500.50"`) → parsed into `Decimal`; never JS numbers over the wire.
- Lists: cursor or offset pagination (`page, pageSize ≤ 100`), `sort`, typed `filters` object; returns `{ rows, total }`.
- Dates as `YYYY-MM-DD` strings for business dates.
- Idempotency: create actions accept `idempotencyKey` (UUID); duplicate key returns the existing record.
- Optimistic locking: updates send `version`; mismatch → `VERSION_CONFLICT`.

## 4. Route handlers (v1)
| Method & path | Purpose | Permission |
|---|---|---|
| `GET /api/health` | liveness + DB ping | public (internal network) |
| `POST /api/files/presign` | presigned PUT URL (validates mime, size ≤ 15 MB) | `files.upload` + owner entity access |
| `GET /api/files/:id` | 302 to short-lived presigned GET | read access to owning entity |
| `GET /api/export/:report?format=pdf|xlsx&...filters` | streamed export | `reports.<name>.export` (audited) |
| `POST /api/bank/:bankAccountId/statement` | CSV/XLSX import | `accounts.bankrec` |
| `GET/POST /api/auth/*` | Auth.js | — |

## 5. Service API sketch (per module, exported)
```ts
// ledger
postVoucher(tx, req: PostingRequest): Promise<JournalEntry>   // validates balance, accounts, dimensions, period
reverseVoucher(tx, entryId, reason): Promise<JournalEntry>
getAccountBalance(q: {accountId, asOf, siteId?, partyId?}): Decimal
getLedger(q): Paginated<LedgerRow>                            // with running balance

// rojmel
createEntry(ctx, input) / submit(ctx, id) / approve(ctx, id) / reject(ctx, id, reason) / post(ctx, id)
dayBook(ctx, {date, accountIds?}) / closeDay(ctx, {accountId, date, counted})

// labour
markAttendance(ctx, {siteId, date, rows[]})  // bulk
runWages(ctx, {from, to, siteId?})            // accrue
payWorker(ctx, {workerId, amount, recoverAdvance})
giveAdvance(ctx, {...})

// inventory
receive / issue / transfer / returnToSupplier / writeOff / stockAt({locationId, asOf})

// reports
siteProfitAndLoss({siteId, from, to, allocation}) · businessPnL · trialBalance · balanceSheet · cashFlow · budgetVariance · closureReport
```

## 6. Validation
One Zod schema per action in `modules/<m>/schema.ts`, imported by both the RHF form (client) and the action (server). Server re-validates always; client validation is UX only. Cross-field rules (e.g., transfer needs `toAccountId`, site required when category requires) via `.superRefine`.

## 7. Rate limits & sizes
Nginx: 10 r/s burst 20 per IP on `/api/auth`, 30 r/s general; body 20 MB on presign/import routes only, 1 MB elsewhere. App: login throttling per account (doc 11).

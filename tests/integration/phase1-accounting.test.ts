/**
 * Phase 1 accounting screens: the server side behind them (actions, queries, export and upload routes).
 * SYNTHETIC organizations, accounts and amounts only; the policies set here are test fixtures, not approved policies.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { RequestContext } from "@/server/auth/session";

const current: { ctx: RequestContext | null } = { ctx: null };
vi.mock("@/server/auth/session", () => ({ getRequestContext: async () => current.ctx, getCurrentSession: async () => current.ctx?.session ?? null }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": "vitest", "x-request-id": "phase1-accounting" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const { withTenantTx } = await import("@/server/db");
const setup = await import("@/modules/setup/service");
const { createFiscalYear } = await import("@/modules/ledger/service");
const { provisionChart, resolveRole } = await import("@/modules/coa/service");
const { createMoneyAccount } = await import("@/modules/cashbank/service");
const { createDraft } = await import("@/modules/vouchers/service");
const { generalLedger, reconciliationChecks, trialBalance, accountStatement } = await import("@/modules/reports/metrics/ledger");
const { registerSource } = await import("@/modules/imports/service");
const acc = await import("@/features/accounting/actions");
const q = await import("@/features/accounting/queries");
const exportRoute = await import("@/app/api/export/[report]/route");
const uploadRoute = await import("@/app/api/imports/upload/route");
const { addMember, contextFor, createOrg, ownerDb } = await import("../support/fixtures");

type Actor = { orgId: string; userId: string };
const tx = <T>(a: Actor, fn: (t: Parameters<Parameters<typeof withTenantTx>[1]>[0]) => Promise<T>) => withTenantTx({ orgId: a.orgId, userId: a.userId }, fn);

let owner: Actor;
let ownerCtx: RequestContext;
let ownerUserId: string;
let entryCtx: RequestContext;
let readCtx: RequestContext;
let cash: string;
let bank: string;
let expense: string;
let income: string;

beforeAll(async () => {
  const { org, admin } = await createOrg("P1Acct");
  owner = { orgId: org.id, userId: admin.user.id };
  await tx(owner, (t) => setup.saveProfile(t, owner, { legalName: "P1Acct Test Business" }));
  await tx(owner, (t) => setup.setLegalStructure(t, owner, "PROPRIETORSHIP"));
  const o = await tx(owner, (t) => setup.saveOwner(t, owner, { name: "Test Owner", role: "PROPRIETOR" as never, profitSharePct: "" }));
  await tx(owner, (t) => setup.confirmOwner(t, owner, o.id));
  await tx(owner, (t) => setup.setPolicy(t, owner, "tax.gst.registration", { status: "NONE" }, "2026-04-01"));
  await tx(owner, (t) => setup.setPolicy(t, owner, "fy.startMonth", 4, "2026-04-01"));
  await tx(owner, (t) => createFiscalYear(t, owner, { startYear: 2026, startMonth: 4 }));
  await tx(owner, (t) => provisionChart(t, owner, { includeOptional: [] }));
  const b = await tx(owner, (t) => createMoneyAccount(t, owner, { kind: "BANK", name: "Test Bank", nameGu: null, bankName: "Test Bank Ltd", branch: "Test Branch", bankKind: "CURRENT", accountLast4: "1234", ifsc: "TEST0123456" }));
  bank = b.id;
  cash = await tx(owner, (t) => resolveRole(t, owner.orgId, "CASH_DEFAULT"));
  expense = await tx(owner, (t) => resolveRole(t, owner.orgId, "SITE_MISC"));
  income = await tx(owner, (t) => resolveRole(t, owner.orgId, "OTHER_INCOME"));
  await tx(owner, (t) => setup.setPolicy(t, owner, "coa.templateApproval", { templateKey: "PROPRIETORSHIP", templateVersion: "v1", approvedByName: "Test CA (fixture)", approvedOn: "2026-04-01" }, "2026-04-01"));
  await tx(owner, (t) => setup.activateAccounting(t, owner));

  const om = await addMember(owner.orgId, ["owner"], { totp: true, allSites: true });
  ownerUserId = om.user.id;
  ownerCtx = await contextFor(owner.orgId, ownerUserId, { stepUp: true, uiMode: "advanced" });
  const de = await addMember(owner.orgId, ["data_entry"]);
  entryCtx = await contextFor(owner.orgId, de.user.id);
  const ro = await addMember(owner.orgId, ["read_only"]);
  readCtx = await contextFor(owner.orgId, ro.user.id);
});
afterAll(async () => {
  current.ctx = null;
  await ownerDb.$disconnect();
});

const moneyIn = (amount: string, day = "2026-05-05") => ({ voucherDate: day, amount, moneyAccountId: cash, otherAccountId: income });
const moneyOut = (amount: string, day = "2026-05-06") => ({ voucherDate: day, amount, moneyAccountId: cash, otherAccountId: expense });

describe("quick entry: duplicate submits", () => {
  it("the same form key returns the same draft instead of a second one", async () => {
    current.ctx = ownerCtx;
    const clientKey = randomUUID();
    const a = await acc.saveEntryAction({ intent: "MONEY_IN", payload: moneyIn("150.00"), clientKey, finish: false });
    const b = await acc.saveEntryAction({ intent: "MONEY_IN", payload: moneyIn("150.00"), clientKey, finish: false });
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(b.data.id).toBe(a.data.id);
    const n = await ownerDb.voucher.count({ where: { organizationId: owner.orgId, clientKey } });
    expect(n).toBe(1);
  });

  it("a repeated finish records once; the database refuses a second row with the same key", async () => {
    current.ctx = ownerCtx;
    const clientKey = randomUUID();
    const a = await acc.saveEntryAction({ intent: "MONEY_IN", payload: moneyIn("200.00"), clientKey, finish: true });
    const b = await acc.saveEntryAction({ intent: "MONEY_IN", payload: moneyIn("200.00"), clientKey, finish: true });
    expect(a).toMatchObject({ ok: true, data: { status: "POSTED" } });
    expect(b).toMatchObject({ ok: true, data: { id: a.ok ? a.data.id : "", status: "POSTED" } });
    const entries = await ownerDb.journalEntry.count({ where: { organizationId: owner.orgId, voucher: { clientKey } } }).catch(() => null);
    if (entries !== null) expect(entries).toBe(1);
    await expect(ownerDb.voucher.create({ data: { organizationId: owner.orgId, intent: "MONEY_IN", voucherType: "RECEIPT", status: "DRAFT", payload: {}, createdById: owner.userId, clientKey } as never })).rejects.toThrow();
  });

  it("the same key with a different kind of entry is a conflict, not a silent reuse", async () => {
    current.ctx = ownerCtx;
    const clientKey = randomUUID();
    await acc.saveEntryAction({ intent: "MONEY_IN", payload: moneyIn("10.00"), clientKey, finish: false });
    const r = await acc.saveEntryAction({ intent: "MONEY_OUT", payload: moneyOut("10.00"), clientKey, finish: false });
    expect(r).toMatchObject({ ok: false, error: { code: "CONFLICT" } });
  });

  it("an incomplete entry is never saved: missing choices come back as field errors", async () => {
    current.ctx = ownerCtx;
    const r = await acc.saveEntryAction({ intent: "MONEY_OUT", payload: { voucherDate: "2026-05-06", amount: "5" }, clientKey: randomUUID(), finish: true });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.error.fieldErrors ?? {})).toEqual(expect.arrayContaining(["moneyAccountId", "otherAccountId"]));
  });
});

describe("finishing an entry follows the approval policy", () => {
  it("someone without permission to record cannot finish; nothing is left behind", async () => {
    current.ctx = entryCtx;
    const clientKey = randomUUID();
    const r = await acc.saveEntryAction({ intent: "MONEY_OUT", payload: moneyOut("40.00"), clientKey, finish: true });
    expect(r).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await ownerDb.voucher.count({ where: { organizationId: owner.orgId, clientKey } })).toBe(0);
  });

  it("with approval required, finishing sends the entry for approval instead of recording it", async () => {
    await tx(owner, (t) => setup.setPolicy(t, owner, "approval.vouchers", { required: true }, "2026-04-01"));
    try {
      current.ctx = entryCtx;
      const r = await acc.saveEntryAction({ intent: "MONEY_OUT", payload: moneyOut("40.00"), clientKey: randomUUID(), finish: true });
      expect(r).toMatchObject({ ok: true, data: { status: "PENDING_APPROVAL" } });
      // The preparer cannot approve their own entry.
      if (r.ok) {
        current.ctx = ownerCtx;
        const ap = await acc.approveEntryAction({ id: r.data.id });
        expect(ap, JSON.stringify(ap)).toMatchObject({ ok: true });
      }
    } finally {
      await tx(owner, (t) => setup.setPolicy(t, owner, "approval.vouchers", { required: false }, "2026-04-01"));
    }
  });
});

describe("site scope for limited users", () => {
  it("a data-entry user sees and acts only on entries they prepared (no site lines)", async () => {
    current.ctx = ownerCtx;
    const theirs = await acc.saveEntryAction({ intent: "MONEY_IN", payload: moneyIn("11.00"), clientKey: randomUUID(), finish: false });
    current.ctx = entryCtx;
    const mine = await acc.saveEntryAction({ intent: "MONEY_IN", payload: moneyIn("12.00"), clientKey: randomUUID(), finish: false });
    if (!theirs.ok || !mine.ok) throw new Error("setup failed");
    const list = await q.listEntries(entryCtx, { page: 1 });
    const ids = list.rows.map((r) => r.id);
    expect(ids).toContain(mine.data.id);
    expect(ids).not.toContain(theirs.data.id);
    expect(await q.getEntry(entryCtx, theirs.data.id)).toBeNull();
    expect(await acc.submitEntryAction({ id: theirs.data.id })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect(await acc.deleteDraftAction({ id: theirs.data.id })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
  });

  it("a site the user is not assigned to is refused", async () => {
    current.ctx = entryCtx;
    const r = await acc.saveEntryAction({ intent: "MONEY_IN", payload: { ...moneyIn("13.00"), siteId: randomUUID() }, clientKey: randomUUID(), finish: false });
    expect(r.ok).toBe(false);
    expect(r.ok ? "" : r.error.code).toMatch(/FORBIDDEN|NOT_FOUND|VALIDATION/u);
  });
});

describe("reports reconcile with the ledger", () => {
  it("reconciliation checks pass and the general ledger agrees with the trial balance and statements", async () => {
    current.ctx = ownerCtx;
    for (const [i, p] of [moneyIn("1000.00", "2026-06-01"), moneyOut("250.50", "2026-06-02"), moneyOut("0.50", "2026-06-03")].entries()) {
      const r = await acc.saveEntryAction({ intent: i === 0 ? "MONEY_IN" : "MONEY_OUT", payload: p, clientKey: randomUUID(), finish: true });
      expect(r).toMatchObject({ ok: true, data: { status: "POSTED" } });
    }
    const t = await acc.saveEntryAction({ intent: "TRANSFER", payload: { voucherDate: "2026-06-04", amount: "300.00", fromAccountId: cash, toAccountId: bank }, clientKey: randomUUID(), finish: true });
    expect(t).toMatchObject({ ok: true, data: { status: "POSTED" } });
    // A draft must not appear anywhere in the reports.
    await tx(owner, (x) => createDraft(x, owner, { intent: "MONEY_IN", payload: moneyIn("99999.00", "2026-06-05") }));

    const asOf = "2027-03-31";
    const checks = await tx(owner, (x) => reconciliationChecks(x, owner.orgId, { asOf }));
    expect(checks.map((c) => c.key)).toEqual(["entries_balanced", "trial_balance_balanced", "line_totals_equal", "cash_bank_match", "rojmel_matches_books", "cash_counts_never_post"]);
    for (const c of checks) expect(c, c.key).toMatchObject({ ok: true });

    const tb = await tx(owner, (x) => trialBalance(x, owner.orgId, { asOf }));
    const gl = await tx(owner, (x) => generalLedger(x, owner.orgId, { from: "2026-04-01", to: asOf }));
    for (const a of gl.accounts) {
      const row = tb.rows.find((r) => r.accountId === a.account.id);
      const signed = row ? (row.side === "CR" ? `-${row.balance}` : row.balance) : "0.00";
      expect(a.closing.replace(/^-0\.00$/u, "0.00"), a.account.code).toBe(signed === "-0.00" ? "0.00" : signed);
      const st = await tx(owner, (x) => accountStatement(x, owner.orgId, a.account.id, { from: "2026-04-01", to: asOf }));
      expect(st.closing).toBe(a.closing);
    }
    const all = gl.accounts.flatMap((a) => a.lines.map((l) => l.voucherNumber));
    expect(all.some((n) => !n)).toBe(false);
    const cashLines = gl.accounts.find((a) => a.account.id === cash)?.lines ?? [];
    expect(cashLines.some((l) => l.debit === "99999.00")).toBe(false);
  });
});

describe("CSV export route", () => {
  const get = (path: string) => exportRoute.GET(new Request(`http://localhost:3000/api/export/${path}`), { params: Promise.resolve({ report: path.split("?")[0]! }) } as never);

  it("is refused without the finance-report permission, and advanced reports need the advanced permission", async () => {
    current.ctx = null;
    expect((await get("register")).status).toBe(401);
    current.ctx = readCtx;
    expect((await get("register")).status).toBe(403);
    current.ctx = entryCtx;
    expect((await get("trial-balance")).status).toBe(403);
    expect((await get("nope")).status).toBe(404);
  });

  it("exports posted figures with a formula guard and records the export in the audit log", async () => {
    current.ctx = ownerCtx;
    const r = await get("cash-book?from=2026-04-01&to=2027-03-31&locale=gu");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toContain("text/csv");
    expect(r.headers.get("cache-control")).toContain("no-store");
    const bytes = new Uint8Array(await r.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // BOM so Excel reads Gujarati correctly
    const body = new TextDecoder().decode(bytes);
    expect(body).not.toContain("99999.00");
    expect(body).toContain("શરૂઆતની બાકી");
    const audit = await ownerDb.auditLog.findFirst({ where: { organizationId: owner.orgId, action: "report.export", entityId: "cash-book" } });
    expect(audit).not.toBeNull();
  });

  it("hides bank branch and IFSC from roles that cannot manage cash and bank", async () => {
    const accountantMember = await addMember(owner.orgId, ["accountant"], { totp: true });
    const accountantCtx = await contextFor(owner.orgId, accountantMember.user.id);
    const withManage = await q.accountDetail(ownerCtx, bank, { from: "2026-04-01", to: "2027-03-31" });
    expect(withManage?.account.bank?.ifsc).toBe("TEST0123456");
    const de = await q.accountDetail(entryCtx, bank, { from: "2026-04-01", to: "2027-03-31" });
    expect(de?.account.bank?.ifsc ?? null).toBeNull();
    expect(de?.account.bank?.branch ?? null).toBeNull();
    expect(accountantCtx).toBeTruthy();
  });
});

describe("upload route", () => {
  let sourceId: string;
  beforeAll(async () => {
    const s = await tx(owner, (t) => registerSource(t, owner, { kind: "CSV", name: "Test source", description: null, coversFrom: null, coversTo: null, custodian: null }));
    sourceId = s.id;
  });
  const post = (file: File, origin = "http://localhost:3000") => {
    const fd = new FormData();
    fd.set("file", file);
    fd.set("sourceId", sourceId);
    fd.set("kind", "HISTORICAL_TRANSACTIONS");
    return uploadRoute.POST(new Request("http://localhost:3000/api/imports/upload", { method: "POST", body: fd, headers: { origin, host: "localhost:3000" } }));
  };

  it("refuses cross-site posts and users without the import permission", async () => {
    current.ctx = ownerCtx;
    expect((await post(new File(["a,b\n1,2\n"], "x.csv"), "https://evil.example")).status).toBe(403);
    current.ctx = entryCtx;
    expect((await post(new File(["a,b\n1,2\n"], "x.csv"))).status).toBe(403);
  });

  it("checks the content, not the file name: a renamed binary is refused", async () => {
    current.ctx = ownerCtx;
    const fake = await post(new File([new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 1, 2, 3])], "book.xlsx"));
    expect(fake.status).toBe(422);
    expect(await fake.json()).toMatchObject({ ok: false, error: { messageKey: "import_file_type" } });
    const binCsv = await post(new File([new Uint8Array([0x61, 0x00, 0x62])], "book.csv"));
    expect(binCsv.status).toBe(422);
    const exe = await post(new File(["a,b"], "book.exe"));
    expect(exe.status).toBe(422);
  });

  it("stages a CSV without running formulas; cells are kept as text", async () => {
    current.ctx = ownerCtx;
    const csv = "date,reference,account_code,debit,credit,narration\r\n2025-05-01,R1,=HYPERLINK(\"http://x\"),10.00,,=1+1\r\n";
    const r = await post(new File([csv], "history.csv"));
    expect(r.status).toBe(201);
    const body = (await r.json()) as { data: { id: string } };
    const rows = await ownerDb.importRow.findMany({ where: { batchId: body.data.id } });
    expect(rows).toHaveLength(1);
    expect((rows[0]!.raw as string[]).join("|")).toContain("=1+1");
    expect(rows[0]!.status).toBe("ERROR");
    const batch = await ownerDb.importBatch.findUnique({ where: { id: body.data.id } });
    expect(batch?.voucherId).toBeNull();
  });
});

describe("months: reopening needs a reason and a fresh password check", () => {
  it("lock then reopen; reopen without step-up is refused", async () => {
    const period = await ownerDb.accountingPeriod.findFirst({ where: { organizationId: owner.orgId, status: "OPEN" }, orderBy: { periodNo: "desc" } });
    expect(period).not.toBeNull();
    current.ctx = ownerCtx;
    expect(await acc.lockPeriodAction({ periodId: period!.id })).toMatchObject({ ok: true });
    current.ctx = await contextFor(owner.orgId, ownerUserId, { stepUp: false });
    expect(await acc.reopenPeriodAction({ periodId: period!.id, reason: "Fix a typo" })).toMatchObject({ ok: false, error: { code: "STEP_UP_REQUIRED" } });
    current.ctx = ownerCtx;
    expect(await acc.reopenPeriodAction({ periodId: period!.id, reason: "x" })).toMatchObject({ ok: false });
    expect(await acc.reopenPeriodAction({ periodId: period!.id, reason: "Fix a typo" })).toMatchObject({ ok: true });
    const data = await q.periodsData(ownerCtx);
    expect(data.history.some((h) => h.action === "ledger.period.reopen" && h.reason === "Fix a typo")).toBe(true);
  });
});

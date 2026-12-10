import { afterAll, describe, expect, it } from "vitest";
import { withTenantTx, type Tx } from "@/server/db";
import { AppError } from "@/server/authz/errors";
import { createFiscalYear, setPeriodStatus, type Actor } from "@/modules/ledger/service";
import { activateAccounting, confirmOwner, getSetupStatus, saveOwner, saveProfile, setLegalStructure, setPolicy } from "@/modules/setup/service";
import { provisionChart, ownerRole, resolveRole, saveAccount } from "@/modules/coa/service";
import { CHART_TEMPLATES, templateIntegrityErrors } from "@/modules/coa/templates";
import { createMoneyAccount } from "@/modules/cashbank/service";
import { approveVoucher, cancelVoucher, createDraft, deleteDraft, intentAvailability, postVoucher, reverseVoucher, submitVoucher, updateDraft } from "@/modules/vouchers/service";
import { accountStatement, journalRegister, moneyAccountBalances, openingVerification, periodStatus, trialBalance } from "@/modules/reports/metrics/ledger";
import { approveImport, cancelImport, commitImport, registerSource, remapImport, stageImport } from "@/modules/imports/service";
import { addMember, createOrg, ownerDb } from "../support/fixtures";

/**
 * Phase 1 setup, chart, gates, vouchers, reports and imports. SYNTHETIC organizations and amounts only:
 * the policies set here are test fixtures, not approved policies for any business.
 */
const tx = <T>(a: Actor, fn: (t: Tx) => Promise<T>) => withTenantTx({ orgId: a.orgId, userId: a.userId }, fn);
const enc = (s: string) => new TextEncoder().encode(s);
async function expectErr(p: Promise<unknown>, key: string) {
  await expect(p).rejects.toSatisfy((e: unknown) => e instanceof AppError && e.messageKey === key);
}

type Setup = { actor: Actor; cash: string; bank: string; owners: string[]; expense: string; income: string };

/** Walks an organization through the wizard steps using services. */
async function setUp(name: string, structure: "PROPRIETORSHIP" | "PARTNERSHIP" | "LLP" | "PRIVATE_LIMITED", opts: { activate?: boolean; gst?: "NONE" | "REGULAR" } = {}): Promise<Setup> {
  const { org, admin } = await createOrg(name);
  const actor = { orgId: org.id, userId: admin.user.id };
  await tx(actor, (t) => saveProfile(t, actor, { legalName: `${name} Test Business` }));
  await tx(actor, (t) => setLegalStructure(t, actor, structure));
  const ownerRoles = { PROPRIETORSHIP: ["PROPRIETOR"], PARTNERSHIP: ["PARTNER", "PARTNER"], LLP: ["DESIGNATED_PARTNER", "DESIGNATED_PARTNER"], PRIVATE_LIMITED: ["DIRECTOR", "DIRECTOR"] }[structure];
  const owners: string[] = [];
  for (const [i, role] of ownerRoles.entries()) {
    const o = await tx(actor, (t) => saveOwner(t, actor, { name: `Test Owner ${i + 1}`, role: role as never, profitSharePct: structure === "PARTNERSHIP" || structure === "LLP" ? "50" : "" }));
    await tx(actor, (t) => confirmOwner(t, actor, o.id));
    owners.push(o.id);
  }
  const gst = opts.gst ?? "NONE";
  await tx(actor, (t) => setPolicy(t, actor, "tax.gst.registration", gst === "NONE" ? { status: "NONE" } : { status: "REGULAR", gstin: "24AAAAA0000A1Z5", stateCode: "24" }, "2026-04-01"));
  await tx(actor, (t) => setPolicy(t, actor, "fy.startMonth", 4, "2026-04-01"));
  await tx(actor, (t) => createFiscalYear(t, actor, { startYear: 2026, startMonth: 4 }));
  await tx(actor, (t) => provisionChart(t, actor, { includeOptional: [] }));
  const bank = await tx(actor, (t) => createMoneyAccount(t, actor, { kind: "BANK", name: "Test Bank", nameGu: null, bankName: "Test Bank Ltd", branch: null, bankKind: "CURRENT", accountLast4: "1234", ifsc: null }));
  const cash = await tx(actor, (t) => resolveRole(t, actor.orgId, "CASH_DEFAULT"));
  const expense = await tx(actor, (t) => resolveRole(t, actor.orgId, "SITE_MISC"));
  const income = await tx(actor, (t) => resolveRole(t, actor.orgId, "OTHER_INCOME"));
  if (opts.activate !== false) {
    await tx(actor, (t) => setPolicy(t, actor, "coa.templateApproval", { templateKey: structure, templateVersion: "v1", approvedByName: "Test CA (fixture)", approvedOn: "2026-04-01" }, "2026-04-01"));
    await tx(actor, (t) => activateAccounting(t, actor));
  }
  return { actor, cash, bank: bank.id, owners, expense, income };
}

afterAll(async () => {
  await ownerDb.$disconnect();
});

describe("chart templates", () => {
  it("every legal-structure template is internally consistent and marked as a draft pending CA review", () => {
    for (const t of Object.values(CHART_TEMPLATES)) {
      expect(templateIntegrityErrors(t), t.key).toEqual([]);
      expect(t.status).toBe("DRAFT_PENDING_CA_REVIEW");
    }
  });
  it("keeps owner equity distinct by structure (no drawings or owner capital for a company)", () => {
    expect(CHART_TEMPLATES.PRIVATE_LIMITED.ownerAccounts.map((o) => o.kind)).toEqual(["CURRENT", "LOAN"]);
    expect(CHART_TEMPLATES.PARTNERSHIP.ownerAccounts.map((o) => o.kind)).toEqual(["CAPITAL", "CURRENT", "DRAWINGS", "LOAN"]);
    expect(CHART_TEMPLATES.PRIVATE_LIMITED.accounts.some((a) => a.role === "SHARE_CAPITAL")).toBe(true);
    expect(CHART_TEMPLATES.PROPRIETORSHIP.accounts.some((a) => a.role === "SHARE_CAPITAL")).toBe(false);
  });
});

describe("business setup and activation gate", () => {
  it("starts with nothing decided: no legal structure, no GST, no activation", async () => {
    const { org, admin } = await createOrg("Fresh");
    const actor = { orgId: org.id, userId: admin.user.id };
    const s = await tx(actor, (t) => getSetupStatus(t, actor.orgId));
    expect(s.legalStructure).toBeNull();
    expect(s.gates).toEqual({ G1: false, G2: false, G3: false, G4: false, G6: false });
    expect(s.activated).toBe(false);
    expect(s.activation.ready).toBe(false);
    await expectErr(tx(actor, (t) => activateAccounting(t, actor)), "setup_not_ready");
  });

  it("validates the owner register per structure", async () => {
    const { org, admin } = await createOrg("Owners");
    const actor = { orgId: org.id, userId: admin.user.id };
    await expectErr(tx(actor, (t) => saveOwner(t, actor, { name: "Partner A", role: "PARTNER" })), "setup_owner_role_mismatch");
    await tx(actor, (t) => setLegalStructure(t, actor, "PARTNERSHIP"));
    await expectErr(tx(actor, (t) => saveOwner(t, actor, { name: "Wrong", role: "DIRECTOR" })), "setup_owner_role_mismatch");
    for (const [name, share] of [["Partner A", "60"], ["Partner B", "33.3333"]] as const) {
      const o = await tx(actor, (t) => saveOwner(t, actor, { name, role: "PARTNER", profitSharePct: share }));
      await tx(actor, (t) => confirmOwner(t, actor, o.id));
    }
    const s = await tx(actor, (t) => getSetupStatus(t, actor.orgId));
    expect(s.steps.owners.issues).toContain("setup_issue_shares_total");
  });

  it("chart provisioning creates accounts and roles but no journal entries", async () => {
    const s = await setUp("Prov", "PARTNERSHIP", { activate: false, gst: "REGULAR" });
    const counts = await tx(s.actor, async (t) => ({
      entries: await t.journalEntry.count(), accounts: await t.account.count(), gst: await t.account.count({ where: { code: "1701" } }),
    }));
    expect(counts.entries).toBe(0);
    expect(counts.accounts).toBeGreaterThan(40);
    expect(counts.gst).toBe(1);
    // per-partner capital/current/drawings accounts
    for (const o of s.owners) for (const k of ["CAPITAL", "CURRENT", "DRAWINGS"] as const) await tx(s.actor, (t) => resolveRole(t, s.actor.orgId, ownerRole(k, o)));
    // re-running provisioning is idempotent
    const again = await tx(s.actor, (t) => provisionChart(t, s.actor, { includeOptional: [] }));
    expect(again.created).toEqual([]);
  });

  it("cannot activate before the CA approval of the chart is recorded; activation locks hard settings", async () => {
    const s = await setUp("Act", "PROPRIETORSHIP", { activate: false });
    const st = await tx(s.actor, (t) => getSetupStatus(t, s.actor.orgId));
    expect(st.activation.missing).toEqual(["accounts"]);
    await expectErr(tx(s.actor, (t) => setPolicy(t, s.actor, "coa.templateApproval", { templateKey: "PARTNERSHIP", templateVersion: "v1", approvedByName: "Test CA", approvedOn: "2026-04-01" }, "2026-04-01")), "setup_coa_not_provisioned");
    await tx(s.actor, (t) => setPolicy(t, s.actor, "coa.templateApproval", { templateKey: "PROPRIETORSHIP", templateVersion: "v1", approvedByName: "Test CA (fixture)", approvedOn: "2026-04-01" }, "2026-04-01"));
    await tx(s.actor, (t) => activateAccounting(t, s.actor));
    await expectErr(tx(s.actor, (t) => setPolicy(t, s.actor, "fy.startMonth", 1, "2026-05-01")), "setup_locked_after_activation");
    await expectErr(tx(s.actor, (t) => setLegalStructure(t, s.actor, "PARTNERSHIP")), "setup_locked_after_activation");
    await expect(tx(s.actor, (t) => t.policySetting.updateMany({ where: { key: "fy.startMonth" }, data: { reason: "tamper" } }))).rejects.toThrow(/locked/u);
  });

  it("validates GSTIN against state and PAN", async () => {
    const { org, admin } = await createOrg("Gst");
    const actor = { orgId: org.id, userId: admin.user.id };
    await tx(actor, (t) => saveProfile(t, actor, { legalName: "Gst Test", pan: "AAAAA0000A" }));
    await expectErr(tx(actor, (t) => setPolicy(t, actor, "tax.gst.registration", { status: "REGULAR", gstin: "24BBBBB0000B1Z5", stateCode: "24" }, "2026-04-01")), "setup_gstin_pan_mismatch");
    await expect(tx(actor, (t) => setPolicy(t, actor, "tax.gst.registration", { status: "REGULAR", gstin: "27AAAAA0000A1Z5", stateCode: "24" }, "2026-04-01"))).rejects.toThrow();
    await tx(actor, (t) => setPolicy(t, actor, "tax.gst.registration", { status: "REGULAR", gstin: "24AAAAA0000A1Z5", stateCode: "24" }, "2026-04-01"));
  });
});

describe("vouchers: lifecycle, gates and segregation of duties", () => {
  it("nothing can be posted before activation", async () => {
    const s = await setUp("Inactive", "PROPRIETORSHIP", { activate: false });
    const v = await tx(s.actor, (t) => createDraft(t, s.actor, { intent: "MONEY_OUT", payload: { voucherDate: "2026-05-01", amount: "100", moneyAccountId: s.cash, otherAccountId: s.expense } }));
    await expectErr(tx(s.actor, (t) => postVoucher(t, s.actor, v.id)), "setup_not_active");
  });

  it("money in / out / transfer post through the engine; posted vouchers are frozen", async () => {
    const s = await setUp("Money", "PARTNERSHIP");
    const ids: string[] = [];
    for (const [intent, payload] of [
      ["MONEY_IN", { voucherDate: "2026-05-02", amount: "5000", moneyAccountId: s.cash, otherAccountId: s.income }],
      ["TRANSFER", { voucherDate: "2026-05-03", amount: "2000", fromAccountId: s.cash, toAccountId: s.bank }],
      ["MONEY_OUT", { voucherDate: "2026-05-04", amount: "750.50", moneyAccountId: s.bank, otherAccountId: s.expense }],
    ] as const) {
      const v = await tx(s.actor, (t) => createDraft(t, s.actor, { intent, payload }));
      const p = await tx(s.actor, (t) => postVoucher(t, s.actor, v.id));
      expect(p.status).toBe("POSTED");
      ids.push(v.id);
    }
    const bal = await tx(s.actor, (t) => moneyAccountBalances(t, s.actor.orgId, { asOf: "2027-03-31" }));
    expect(bal.totalCash).toBe("3000.00");
    expect(bal.totalBank).toBe("1249.50");
    const tb = await tx(s.actor, (t) => trialBalance(t, s.actor.orgId, { asOf: "2027-03-31" }));
    expect(tb.balanced).toBe(true);
    await expect(tx(s.actor, (t) => t.voucher.update({ where: { id: ids[0]! }, data: { narration: "edit" } }))).rejects.toThrow(/cannot be changed/u);
    await expect(tx(s.actor, (t) => t.voucherLine.deleteMany({ where: { voucherId: ids[0]! } }))).rejects.toThrow(/only in a draft/u);
    await expectErr(tx(s.actor, (t) => updateDraft(t, s.actor, { id: ids[0]!, version: 1, payload: {} })), "voucher_not_draft");
    await expectErr(tx(s.actor, (t) => deleteDraft(t, s.actor, ids[0]!)), "voucher_not_draft");
    // statement continuity: opening + movements = closing
    const st = await tx(s.actor, (t) => accountStatement(t, s.actor.orgId, s.cash, { from: "2026-05-03", to: "2026-05-31" }));
    expect(st.opening).toBe("5000.00");
    expect(st.closing).toBe("3000.00");
  });

  it("simple intents refuse the wrong kind of account", async () => {
    const s = await setUp("Rules", "PROPRIETORSHIP");
    await expectErr(tx(s.actor, (t) => createDraft(t, s.actor, { intent: "MONEY_OUT", payload: { voucherDate: "2026-05-02", amount: "10", moneyAccountId: s.cash, otherAccountId: s.bank } })), "voucher_use_transfer");
    const capital = await tx(s.actor, (t) => resolveRole(t, s.actor.orgId, ownerRole("CAPITAL", s.owners[0]!)));
    await expectErr(tx(s.actor, (t) => createDraft(t, s.actor, { intent: "MONEY_IN", payload: { voucherDate: "2026-05-02", amount: "10", moneyAccountId: s.cash, otherAccountId: capital } })), "voucher_use_owner_entry");
    await expectErr(tx(s.actor, (t) => createDraft(t, s.actor, { intent: "TRANSFER", payload: { voucherDate: "2026-05-02", amount: "10", fromAccountId: s.cash, toAccountId: s.cash } })), "voucher_same_account");
    await expectErr(tx(s.actor, (t) => createDraft(t, s.actor, { intent: "MONEY_IN", payload: { voucherDate: "2026-05-02", amount: "0", moneyAccountId: s.cash, otherAccountId: s.income } })), "VALIDATION");
  });

  it("owner intents stay disabled until their gates are recorded; scenarios A and D under synthetic test policies", async () => {
    const s = await setUp("OwnerGate", "PARTNERSHIP");
    const avail = await tx(s.actor, (t) => intentAvailability(t, s.actor.orgId));
    expect(avail.OWNER_CAPITAL_IN.enabled).toBe(true); // G1 recorded in the fixture
    expect(avail.OWNER_PAID_EXPENSE).toEqual({ enabled: false, reason: "voucher_gate_closed" });
    const v = await tx(s.actor, (t) => createDraft(t, s.actor, { intent: "OWNER_CAPITAL_IN", payload: { voucherDate: "2026-06-01", amount: "100000", ownerId: s.owners[0]!, moneyAccountId: s.cash } }));
    await tx(s.actor, (t) => postVoucher(t, s.actor, v.id));
    const tb = await tx(s.actor, (t) => trialBalance(t, s.actor.orgId, { asOf: "2027-03-31" }));
    expect(tb.rows.filter((r) => r.accountClass === "INCOME")).toEqual([]); // scenario A: revenue unchanged
    // Scenario D needs G3: refused while the decision is absent, works once a test policy is recorded.
    await expectErr(tx(s.actor, (t) => createDraft(t, s.actor, { intent: "OWNER_PAID_EXPENSE", payload: { voucherDate: "2026-06-02", amount: "10000", ownerId: s.owners[1]!, expenseAccountId: s.expense } })), "voucher_gate_closed");
    await tx(s.actor, (t) => setPolicy(t, s.actor, "owner.paidExpenseTreatment", "PAYABLE", "2026-04-01", "test fixture"));
    const d = await tx(s.actor, (t) => createDraft(t, s.actor, { intent: "OWNER_PAID_EXPENSE", payload: { voucherDate: "2026-06-02", amount: "10000", ownerId: s.owners[1]!, expenseAccountId: s.expense } }));
    const cashBefore = (await tx(s.actor, (t) => moneyAccountBalances(t, s.actor.orgId, { asOf: "2027-03-31" }))).totalCash;
    await tx(s.actor, (t) => postVoucher(t, s.actor, d.id));
    expect((await tx(s.actor, (t) => moneyAccountBalances(t, s.actor.orgId, { asOf: "2027-03-31" }))).totalCash).toBe(cashBefore);
    const current = await tx(s.actor, (t) => resolveRole(t, s.actor.orgId, ownerRole("CURRENT", s.owners[1]!)));
    const st = await tx(s.actor, (t) => accountStatement(t, s.actor.orgId, current, { from: "2026-04-01", to: "2027-03-31" }));
    expect(st.closing).toBe("-10000.00"); // business owes the partner
  });

  it("drawings and owner capital are not available to a private limited company", async () => {
    const s = await setUp("PvtLtd", "PRIVATE_LIMITED");
    const avail = await tx(s.actor, (t) => intentAvailability(t, s.actor.orgId));
    expect(avail.OWNER_DRAWINGS.reason).toBe("voucher_not_for_structure");
    expect(avail.OWNER_CAPITAL_IN.reason).toBe("voucher_not_for_structure");
  });

  it("approval workflow: required by policy, preparer cannot approve, then posts", async () => {
    const s = await setUp("Approve", "PROPRIETORSHIP");
    await tx(s.actor, (t) => setPolicy(t, s.actor, "approval.vouchers", { required: true }, "2026-04-01"));
    const clerk = await addMember(s.actor.orgId, ["data_entry"]);
    const clerkActor = { orgId: s.actor.orgId, userId: clerk.user.id };
    const v = await tx(clerkActor, (t) => createDraft(t, clerkActor, { intent: "MONEY_OUT", payload: { voucherDate: "2026-05-05", amount: "300", moneyAccountId: s.cash, otherAccountId: s.expense } }));
    await expectErr(tx(s.actor, (t) => postVoucher(t, s.actor, v.id)), "voucher_needs_approval");
    await tx(clerkActor, (t) => submitVoucher(t, clerkActor, v.id));
    await expectErr(tx(clerkActor, (t) => approveVoucher(t, clerkActor, v.id)), "voucher_self_approval");
    await tx(s.actor, (t) => approveVoucher(t, s.actor, v.id));
    const p = await tx(s.actor, (t) => postVoucher(t, s.actor, v.id));
    expect(p.status).toBe("POSTED");
    const again = await tx(s.actor, (t) => postVoucher(t, s.actor, v.id)); // idempotent
    expect(again.journalEntryId).toBe(p.journalEntryId);
  });

  it("cancel (unposted) and reverse (posted) follow the correction workflow", async () => {
    const s = await setUp("Correct", "PROPRIETORSHIP");
    const draft = await tx(s.actor, (t) => createDraft(t, s.actor, { intent: "MONEY_OUT", payload: { voucherDate: "2026-05-06", amount: "99", moneyAccountId: s.cash, otherAccountId: s.expense } }));
    await tx(s.actor, (t) => cancelVoucher(t, s.actor, draft.id, "not needed"));
    await expectErr(tx(s.actor, (t) => postVoucher(t, s.actor, draft.id)), "voucher_not_draft");
    const v = await tx(s.actor, (t) => createDraft(t, s.actor, { intent: "MONEY_IN", payload: { voucherDate: "2026-05-06", amount: "1000", moneyAccountId: s.cash, otherAccountId: s.income } }));
    await tx(s.actor, (t) => postVoucher(t, s.actor, v.id));
    await tx(s.actor, (t) => reverseVoucher(t, s.actor, { id: v.id, reason: "wrong account", reversalDate: "2026-05-07" }));
    const bal = await tx(s.actor, (t) => moneyAccountBalances(t, s.actor.orgId, { asOf: "2027-03-31" }));
    expect(bal.totalCash).toBe("0.00");
    const reg = await tx(s.actor, (t) => journalRegister(t, s.actor.orgId, { from: "2026-04-01", to: "2027-03-31" }));
    expect(reg.map((e) => e.status).sort()).toEqual(["POSTED", "REVERSED"]);
  });

  it("a locked month rejects voucher posting; period status reports counts", async () => {
    const s = await setUp("Locked", "PROPRIETORSHIP");
    const periods = await tx(s.actor, (t) => periodStatus(t, s.actor.orgId));
    const may = periods[0]!.periods.find((p) => p.periodNo === 2)!;
    await tx(s.actor, (t) => setPeriodStatus(t, s.actor, { periodId: may.id, status: "LOCKED", reason: "closed" }));
    const v = await tx(s.actor, (t) => createDraft(t, s.actor, { intent: "MONEY_OUT", payload: { voucherDate: "2026-05-08", amount: "5", moneyAccountId: s.cash, otherAccountId: s.expense } }));
    await expectErr(tx(s.actor, (t) => postVoucher(t, s.actor, v.id)), "ledger_period_locked");
  });

  it("other organizations cannot read or act on vouchers", async () => {
    const a = await setUp("IsoA", "PROPRIETORSHIP");
    const b = await setUp("IsoB", "PROPRIETORSHIP");
    const v = await tx(a.actor, (t) => createDraft(t, a.actor, { intent: "MONEY_OUT", payload: { voucherDate: "2026-05-09", amount: "5", moneyAccountId: a.cash, otherAccountId: a.expense } }));
    expect(await tx(b.actor, (t) => t.voucher.findFirst({ where: { id: v.id } }))).toBeNull();
    await expectErr(tx(b.actor, (t) => postVoucher(t, b.actor, v.id)), "NOT_FOUND");
    await expectErr(tx(b.actor, (t) => createDraft(t, b.actor, { intent: "MONEY_OUT", payload: { voucherDate: "2026-05-09", amount: "5", moneyAccountId: a.cash, otherAccountId: b.expense } })), "ledger_account_unusable");
  });
});

describe("chart management protections", () => {
  it("refuses duplicate codes, invalid parents and type changes of system accounts", async () => {
    const s = await setUp("CoaMgmt", "PROPRIETORSHIP", { activate: false });
    const header = await tx(s.actor, (t) => t.account.findFirstOrThrow({ where: { code: "6100" } }));
    await expectErr(tx(s.actor, (t) => saveAccount(t, s.actor, { code: "6103", name: "Dup", nameGu: null, groupKey: "admin_overhead", parentId: header.id, description: null, isGroup: false })), "coa_code_taken");
    const cashHeader = await tx(s.actor, (t) => t.account.findFirstOrThrow({ where: { code: "1100" } }));
    await expectErr(tx(s.actor, (t) => saveAccount(t, s.actor, { code: "6150", name: "Bad parent", nameGu: null, groupKey: "admin_overhead", parentId: cashHeader.id, description: null, isGroup: false })), "coa_parent_invalid");
    const sys = await tx(s.actor, (t) => t.account.findFirstOrThrow({ where: { code: "6103" } }));
    await expectErr(tx(s.actor, (t) => saveAccount(t, s.actor, { id: sys.id, code: "6103", name: sys.name, nameGu: null, groupKey: "other_income", parentId: null, description: null, isGroup: false })), "coa_type_locked");
    const added = await tx(s.actor, (t) => saveAccount(t, s.actor, { code: "6150", name: "Site security", nameGu: "સાઇટ સુરક્ષા", groupKey: "admin_overhead", parentId: header.id, description: null, isGroup: false }));
    expect(added.accountClass).toBe("EXPENSE");
  });
});

describe("historical import staging (scenario L)", () => {
  const csv = (rows: string[]) => enc(["account_code,debit,credit,site_code,narration", ...rows].join("\n"));

  it("stages, flags errors and duplicates, reconciles, and commits only through gate G6 at the cutover date", async () => {
    const s = await setUp("Import", "PROPRIETORSHIP");
    const src = (await tx(s.actor, (t) => registerSource(t, s.actor, { kind: "CSV", name: "Synthetic test file" }))).id;
    const capitalCode = (await tx(s.actor, (t) => t.account.findFirstOrThrow({ where: { name: { startsWith: "Proprietor's capital" } } }))).code;
    const bad = await tx(s.actor, (t) => stageImport(t, s.actor, { sourceId: src, kind: "OPENING_BALANCES", fileName: "ob.csv", asOfDate: "2026-04-01",
      bytes: csv(["1101,25000.00,,,cash", "1101,25000.00,,,cash", "9999,1,,,", `${capitalCode},,24000,,`]) }));
    expect(bad.summary).toMatchObject({ rows: 4, valid: 2, errors: 1, duplicates: 1, balanced: false, difference: "1000.00" });
    await expectErr(tx(s.actor, (t) => approveImport(t, s.actor, bad.batch.id)), "import_has_errors");
    await expectErr(tx(s.actor, (t) => stageImport(t, s.actor, { sourceId: src, kind: "OPENING_BALANCES", fileName: "again.csv", asOfDate: "2026-04-01", bytes: csv(["1101,25000.00,,,cash", "1101,25000.00,,,cash", "9999,1,,,", `${capitalCode},,24000,,`]) })), "import_same_file");
    await tx(s.actor, (t) => cancelImport(t, s.actor, bad.batch.id));

    const good = await tx(s.actor, (t) => stageImport(t, s.actor, { sourceId: src, kind: "OPENING_BALANCES", fileName: "ob2.csv", asOfDate: "2026-04-01",
      bytes: csv(["1101,\"25,000.00\",,,cash in hand", `${capitalCode},,25000,,opening capital`]) }));
    expect(good.summary).toMatchObject({ valid: 2, balanced: true, totalDebit: "25000.00" });
    await tx(s.actor, (t) => approveImport(t, s.actor, good.batch.id));
    await expectErr(tx(s.actor, (t) => commitImport(t, s.actor, good.batch.id)), "import_gate_closed");
    await tx(s.actor, (t) => setPolicy(t, s.actor, "migration.strategy", { strategy: "OPENING_AT_CUTOVER", cutoverDate: "2026-05-01", sourceDescription: "synthetic test file", approvedByName: "Test Owner" }, "2026-04-01"));
    await expectErr(tx(s.actor, (t) => commitImport(t, s.actor, good.batch.id)), "import_as_of_not_cutover");
    await tx(s.actor, (t) => setPolicy(t, s.actor, "migration.strategy", { strategy: "OPENING_AT_CUTOVER", cutoverDate: "2026-04-01", sourceDescription: "synthetic test file", approvedByName: "Test Owner" }, "2026-04-01"));
    await tx(s.actor, (t) => commitImport(t, s.actor, good.batch.id));
    const ov = await tx(s.actor, (t) => openingVerification(t, s.actor.orgId));
    expect(ov).toMatchObject({ balanced: true, totalDebit: "25000.00", lines: 2 });

    // A second opening batch with different rows is staged but cannot post: one live opening per book.
    const second = await tx(s.actor, (t) => stageImport(t, s.actor, { sourceId: src, kind: "OPENING_BALANCES", fileName: "ob3.csv", asOfDate: "2026-04-01", bytes: csv([`1101,10,,,x`, `${capitalCode},,10,,y`]) }));
    await tx(s.actor, (t) => approveImport(t, s.actor, second.batch.id));
    await expect(tx(s.actor, (t) => commitImport(t, s.actor, second.batch.id))).rejects.toThrow();
    // The same rows as the committed file are flagged as duplicates.
    const dup = await tx(s.actor, (t) => stageImport(t, s.actor, { sourceId: src, kind: "OPENING_BALANCES", fileName: "ob4.csv", asOfDate: "2026-04-01", bytes: csv(["1101,25000,,,different note", `${capitalCode},,25000.00,,`]) }));
    expect(dup.summary.duplicates).toBe(2);
  });

  it("maps columns by header, supports remapping, and keeps historical transactions in staging", async () => {
    const s = await setUp("History", "PROPRIETORSHIP");
    const src = (await tx(s.actor, (t) => registerSource(t, s.actor, { kind: "CSV", name: "Synthetic test file" }))).id;
    const r = await tx(s.actor, (t) => stageImport(t, s.actor, { sourceId: src, kind: "HISTORICAL_TRANSACTIONS", fileName: "hist.csv", asOfDate: null,
      bytes: enc("Voucher No,Date,Code,Amount Dr,Amount Cr\nH1,15-04-2026,1101,100,\nH1,15/04/2026,4201,,100\n") }));
    expect(r.missingFields).toEqual([]);
    expect(r.summary).toMatchObject({ valid: 2, balanced: true });
    const r2 = await tx(s.actor, (t) => remapImport(t, s.actor, r.batch.id, { date: 1, reference: 0, account_code: 2, debit: 4, credit: 3, site_code: null, narration: null }));
    expect(r2.valid).toBe(2);
    await tx(s.actor, (t) => approveImport(t, s.actor, r.batch.id));
    await expectErr(tx(s.actor, (t) => commitImport(t, s.actor, r.batch.id)), "import_history_commit_disabled");
  });

  it("rejects unreadable or oversized files", async () => {
    const s = await setUp("BadFile", "PROPRIETORSHIP", { activate: false });
    const src = (await tx(s.actor, (t) => registerSource(t, s.actor, { kind: "CSV", name: "Synthetic test file" }))).id;
    await expectErr(tx(s.actor, (t) => stageImport(t, s.actor, { sourceId: src, kind: "OPENING_BALANCES", fileName: "x.pdf", asOfDate: "2026-04-01", bytes: enc("a,b\n1,2") })), "import_file_type");
    await expectErr(tx(s.actor, (t) => stageImport(t, s.actor, { sourceId: src, kind: "OPENING_BALANCES", fileName: "x.xlsx", asOfDate: "2026-04-01", bytes: enc("not a zip") })), "import_file_unreadable");
    await expectErr(tx(s.actor, (t) => stageImport(t, s.actor, { sourceId: src, kind: "OPENING_BALANCES", fileName: "big.csv", asOfDate: "2026-04-01", bytes: new Uint8Array(3 * 1024 * 1024) })), "import_file_too_large");
  });
});

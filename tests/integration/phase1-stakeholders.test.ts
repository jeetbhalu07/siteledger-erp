import { afterAll, describe, expect, it } from "vitest";
import { withTenantTx, type Tx } from "@/server/db";
import { AppError } from "@/server/authz/errors";
import { createFiscalYear, type Actor } from "@/modules/ledger/service";
import { activateAccounting, confirmOwner, getSetupStatus, saveOwner, saveProfile, setLegalStructure, setOwnerActive, setPolicy } from "@/modules/setup/service";
import { provisionChart, resolveRole } from "@/modules/coa/service";
import { createMoneyAccount } from "@/modules/cashbank/service";
import { createDraft, postVoucher } from "@/modules/vouchers/service";
import { ownerPositions } from "@/modules/reports/metrics/owners";
import { trialBalance } from "@/modules/reports/metrics/ledger";
import { approveImport, archiveImport, cancelImport, commitImport, registerSource, reviewImport, stageImport, stageManual } from "@/modules/imports/service";
import { addMember, createOrg, ownerDb } from "../support/fixtures";

/**
 * Business requirements update (2026-12-09) acceptance tests: undecided structure / GST, multiple draft stakeholders,
 * independent ownership fields, owner privacy, and source-independent migration staging.
 * SYNTHETIC data only. Policies recorded here are fixtures, not approved policies.
 */
const tx = <T>(a: Actor, fn: (t: Tx) => Promise<T>) => withTenantTx({ orgId: a.orgId, userId: a.userId }, fn);
const enc = (s: string) => new TextEncoder().encode(s);
async function expectErr(p: Promise<unknown>, key: string) {
  await expect(p).rejects.toSatisfy((e: unknown) => e instanceof AppError && e.messageKey === key);
}
async function freshOrg(name: string) {
  const { org, admin } = await createOrg(name);
  const actor = { orgId: org.id, userId: admin.user.id };
  await tx(actor, (t) => saveProfile(t, actor, { legalName: `${name} Test Business` }));
  return actor;
}

afterAll(async () => {
  await ownerDb.$disconnect();
});

describe("undecided legal structure and GST", () => {
  it("allows several draft stakeholders before the structure is known; creates no accounts or entries", async () => {
    const a = await freshOrg("Undecided");
    await tx(a, (t) => setLegalStructure(t, a, "UNDECIDED"));
    for (const n of ["Owner One", "Owner Two", "Owner Three"]) await tx(a, (t) => saveOwner(t, a, { name: n, role: "TO_BE_CONFIRMED" }));
    await expectErr(tx(a, (t) => saveOwner(t, a, { name: "Wrong", role: "PARTNER" })), "setup_owner_role_mismatch");
    const counts = await tx(a, async (t) => ({ owners: await t.businessOwner.count(), accounts: await t.account.count(), entries: await t.journalEntry.count() }));
    expect(counts).toEqual({ owners: 3, accounts: 0, entries: 0 });
    const st = await tx(a, (t) => getSetupStatus(t, a.orgId));
    expect(st.steps.structure).toMatchObject({ state: "undecided", waitingOn: ["OWNER", "CA"], blocksActivation: true });
    expect(st.steps.owners.issues).toEqual(["setup_structure_undecided"]);
    const one = await tx(a, (t) => t.businessOwner.findFirstOrThrow());
    await expectErr(tx(a, (t) => confirmOwner(t, a, one.id)), "setup_structure_undecided");
  });

  it("an undecided structure never selects a legal-form chart template, and activation stays blocked", async () => {
    const a = await freshOrg("NoTemplate");
    await tx(a, (t) => setLegalStructure(t, a, "UNDECIDED"));
    await tx(a, (t) => setPolicy(t, a, "tax.gst.registration", { status: "NONE" }, "2026-04-01"));
    await expectErr(tx(a, (t) => provisionChart(t, a, { includeOptional: [] })), "setup_structure_undecided");
    await expectErr(tx(a, (t) => activateAccounting(t, a)), "setup_not_ready");
    expect(await tx(a, (t) => t.account.count())).toBe(0);
  });

  it("undecided GST is recorded explicitly, keeps G4 closed and blocks the chart (no tax accounts either way)", async () => {
    const a = await freshOrg("GstUnknown");
    await tx(a, (t) => setLegalStructure(t, a, "PARTNERSHIP"));
    await tx(a, (t) => setPolicy(t, a, "tax.gst.registration", { status: "UNDECIDED" }, "2026-04-01"));
    const st = await tx(a, (t) => getSetupStatus(t, a.orgId));
    expect(st.gstStatus).toBe("UNDECIDED");
    expect(st.gates.G4).toBe(false);
    expect(st.steps.gst).toMatchObject({ state: "undecided", blocksActivation: true });
    await expectErr(tx(a, (t) => provisionChart(t, a, { includeOptional: [] })), "setup_gst_undecided");
    expect(await tx(a, (t) => t.account.count())).toBe(0);
  });
});

describe("independent ownership fields", () => {
  it("capital, ownership, profit share and loss share are stored separately and never derived from each other", async () => {
    const a = await freshOrg("Fields");
    await tx(a, (t) => setLegalStructure(t, a, "PARTNERSHIP"));
    const p1 = await tx(a, (t) => saveOwner(t, a, { name: "Partner One", role: "PARTNER", agreedCapital: "500000" }));
    expect(p1.ownershipPct).toBeNull();
    expect(p1.profitSharePct).toBeNull();
    const p2 = await tx(a, (t) => saveOwner(t, a, { name: "Partner Two", role: "PARTNER", ownershipPct: "60" }));
    expect(p2.profitSharePct).toBeNull();
    expect(p2.lossSharePct).toBeNull();
    expect(p2.agreedCapital).toBeNull();
    for (const p of [p1, p2]) await tx(a, (t) => confirmOwner(t, a, p.id));
    const st = await tx(a, (t) => getSetupStatus(t, a.orgId));
    expect(st.steps.owners.issues).toContain("setup_issue_shares_missing");
    // Different profit and loss shares are allowed; loss shares must be complete when given.
    await tx(a, (t) => saveOwner(t, a, { id: p1.id, name: "Partner One", role: "PARTNER", profitSharePct: "70", lossSharePct: "50" }));
    await tx(a, (t) => saveOwner(t, a, { id: p2.id, name: "Partner Two", role: "PARTNER", ownershipPct: "60", profitSharePct: "30" }));
    expect((await tx(a, (t) => getSetupStatus(t, a.orgId))).steps.owners.issues).toEqual(["setup_issue_loss_shares"]);
    await tx(a, (t) => saveOwner(t, a, { id: p2.id, name: "Partner Two", role: "PARTNER", ownershipPct: "60", profitSharePct: "30", lossSharePct: "50" }));
    expect((await tx(a, (t) => getSetupStatus(t, a.orgId))).steps.owners.state).toBe("done");
    // The database rejects out-of-range values even outside the service.
    await expect(tx(a, (t) => t.businessOwner.update({ where: { id: p1.id }, data: { ownershipPct: "120" } }))).rejects.toThrow();
    await expect(tx(a, (t) => t.businessOwner.delete({ where: { id: p1.id } }))).rejects.toThrow(/kept/u);
  });

  it("a linked user must belong to the same organization", async () => {
    const a = await freshOrg("Link");
    const other = await createOrg("LinkOther");
    const stranger = await addMember(other.org.id, ["read_only"]);
    await expect(tx(a, (t) => saveOwner(t, a, { name: "Linked", role: "TO_BE_CONFIRMED", linkedUserId: stranger.user.id }))).rejects.toThrow();
    const member = await addMember(a.orgId, ["read_only"]);
    const ok = await tx(a, (t) => saveOwner(t, a, { name: "Linked", role: "TO_BE_CONFIRMED", linkedUserId: member.user.id }));
    expect(ok.linkedUserId).toBe(member.user.id);
  });
});

/** A fully set-up partnership (synthetic) with two confirmed partners and accounting switched on. */
async function activePartnership(name: string) {
  const a = await freshOrg(name);
  await tx(a, (t) => setLegalStructure(t, a, "PARTNERSHIP"));
  const owners: string[] = [];
  for (const n of ["Partner A", "Partner B"]) {
    const o = await tx(a, (t) => saveOwner(t, a, { name: n, role: "PARTNER", profitSharePct: "50" }));
    await tx(a, (t) => confirmOwner(t, a, o.id));
    owners.push(o.id);
  }
  await tx(a, (t) => setPolicy(t, a, "tax.gst.registration", { status: "NONE" }, "2026-04-01"));
  await tx(a, (t) => setPolicy(t, a, "fy.startMonth", 4, "2026-04-01"));
  await tx(a, (t) => createFiscalYear(t, a, { startYear: 2026, startMonth: 4 }));
  await tx(a, (t) => provisionChart(t, a, { includeOptional: [] }));
  await tx(a, (t) => createMoneyAccount(t, a, { kind: "BANK", name: "Test Bank", nameGu: null, bankName: "Test Bank Ltd", branch: null, bankKind: "CURRENT", accountLast4: "1234", ifsc: null }));
  await tx(a, (t) => setPolicy(t, a, "coa.templateApproval", { templateKey: "PARTNERSHIP", templateVersion: "v1", approvedByName: "Test CA (fixture)", approvedOn: "2026-04-01" }, "2026-04-01"));
  await tx(a, (t) => activateAccounting(t, a));
  const cash = await tx(a, (t) => resolveRole(t, a.orgId, "CASH_DEFAULT"));
  const expense = await tx(a, (t) => resolveRole(t, a.orgId, "SITE_MISC"));
  return { a, owners, cash, expense };
}

describe("owner money and owner-wise figures", () => {
  it("draft stakeholders cannot be used in owner entries; owner-funded expenses need the policy", async () => {
    const { a, owners, cash, expense } = await activePartnership("OwnerMoney");
    const draft = await tx(a, (t) => saveOwner(t, a, { name: "New Partner", role: "PARTNER" }));
    await expectErr(tx(a, (t) => createDraft(t, a, { intent: "OWNER_CAPITAL_IN", payload: { voucherDate: "2026-06-01", amount: "1000", ownerId: draft.id, moneyAccountId: cash } })), "voucher_owner_unconfirmed");
    await tx(a, (t) => setOwnerActive(t, a, draft.id, false));
    await expectErr(tx(a, (t) => createDraft(t, a, { intent: "OWNER_PAID_EXPENSE", payload: { voucherDate: "2026-06-02", amount: "100", ownerId: owners[0]!, expenseAccountId: expense } })), "voucher_gate_closed");
    await expectErr(tx(a, (t) => createDraft(t, a, { intent: "OWNER_REIMBURSE", payload: { voucherDate: "2026-06-02", amount: "100", ownerId: owners[0]!, moneyAccountId: cash } })), "voucher_gate_closed");
  });

  it("owner-wise figures come from the ledger, kept separate per kind; ownership % is not touched by capital", async () => {
    const { a, owners, cash, expense } = await activePartnership("OwnerWise");
    const post = async (intent: string, payload: Record<string, string>) => {
      const v = await tx(a, (t) => createDraft(t, a, { intent, payload }));
      await tx(a, (t) => postVoucher(t, a, v.id));
    };
    await post("OWNER_CAPITAL_IN", { voucherDate: "2026-06-01", amount: "200000", ownerId: owners[0]!, moneyAccountId: cash });
    await post("OWNER_DRAWINGS", { voucherDate: "2026-06-03", amount: "5000", ownerId: owners[0]!, moneyAccountId: cash });
    await tx(a, (t) => setPolicy(t, a, "owner.paidExpenseTreatment", "PAYABLE", "2026-04-01", "test fixture"));
    await post("OWNER_PAID_EXPENSE", { voucherDate: "2026-06-04", amount: "12000", ownerId: owners[1]!, expenseAccountId: expense });
    await post("OWNER_REIMBURSE", { voucherDate: "2026-06-05", amount: "7000", ownerId: owners[1]!, moneyAccountId: cash });
    const pos = await tx(a, (t) => ownerPositions(t, a.orgId, { asOf: "2027-03-31" }));
    const [p1, p2] = owners.map((id) => pos.find((p) => p.ownerId === id)!);
    expect(p1).toMatchObject({ contributions: "200000.00", capitalBalance: "200000.00", withdrawals: "5000.00", ownerFundedExpenses: "0.00", outstandingReimbursements: "0.00", profitAllocation: null });
    expect(p2).toMatchObject({ contributions: "0.00", ownerFundedExpenses: "12000.00", reimbursementsReceived: "7000.00", outstandingReimbursements: "5000.00", withdrawals: "0.00" });
    const stored = await tx(a, (t) => t.businessOwner.findUniqueOrThrow({ where: { id: owners[0]! } }));
    expect(stored.ownershipPct).toBeNull(); // capital did not create an ownership percentage
    expect((await tx(a, (t) => trialBalance(t, a.orgId, { asOf: "2027-03-31" }))).balanced).toBe(true);
  });
});

describe("privacy and isolation", () => {
  it("stakeholder records and owner figures are invisible to other organizations", async () => {
    const { a, owners } = await activePartnership("PrivA");
    const b = await freshOrg("PrivB");
    expect(await tx(b, (t) => t.businessOwner.findMany({ where: { id: { in: owners } } }))).toEqual([]);
    await expectErr(tx(b, (t) => confirmOwner(t, b, owners[0]!)), "NOT_FOUND");
    await expectErr(tx(b, (t) => saveOwner(t, b, { id: owners[0]!, name: "Hijack", role: "TO_BE_CONFIRMED" })), "NOT_FOUND");
    expect(await tx(b, (t) => ownerPositions(t, b.orgId, { asOf: "2027-03-31" }))).toEqual([]);
    expect((await tx(a, (t) => ownerPositions(t, a.orgId, { asOf: "2027-03-31" }))).length).toBe(2);
  });

  it("no personal book can be created (Phase 3 privacy controls first), so business users cannot reach one", async () => {
    const { a } = await activePartnership("PersonalBook");
    await expect(tx(a, (t) => t.book.create({ data: { organizationId: a.orgId, kind: "OWNER_PERSONAL", name: "Personal" } }))).rejects.toThrow();
    await expect(ownerDb.book.create({ data: { organizationId: a.orgId, kind: "OWNER_PERSONAL", name: "Personal" } })).rejects.toThrow();
    expect(await tx(a, (t) => t.book.count({ where: { kind: { not: "BUSINESS" } } }))).toBe(0);
  });
});

describe("source-independent migration staging", () => {
  const ob = (rows: string[]) => enc(["account_code,debit,credit,site_code,narration", ...rows].join("\n"));

  it("keeps provenance, stays in staging until approval, and posts nothing while staged", async () => {
    const { a } = await activePartnership("Prov");
    const src = await tx(a, (t) => registerSource(t, a, { kind: "EXCEL", name: "Synthetic workbook", coversFrom: "2025-04-01", coversTo: "2026-03-31" }));
    const r = await tx(a, (t) => stageImport(t, a, { sourceId: src.id, kind: "OPENING_BALANCES", fileName: "ob.csv", asOfDate: "2026-04-01", bytes: ob(["1101,100,,,", "2101,,100,,"]) }));
    const rows = await tx(a, (t) => t.importRow.findMany({ where: { batchId: r.batch.id }, orderBy: { rowNo: "asc" } }));
    expect(rows.map((x) => x.sourceRef)).toEqual(["ob.csv#row 2", "ob.csv#row 3"]);
    expect(await tx(a, (t) => t.journalEntry.count())).toBe(0);
    await expectErr(tx(a, (t) => commitImport(t, a, r.batch.id)), "import_not_approved");
    expect(await tx(a, (t) => t.journalEntry.count())).toBe(0);
  });

  it("transcribed and AI-extracted rows need a recorded review; an AI batch reviewer cannot also approve it", async () => {
    const { a } = await activePartnership("Review");
    const helper = await addMember(a.orgId, ["accountant"]);
    const h = { orgId: a.orgId, userId: helper.user.id };
    const src = await tx(a, (t) => registerSource(t, a, { kind: "RECEIPTS_INVOICES", name: "Synthetic receipts" }));
    const r = await tx(a, (t) => stageManual(t, a, { sourceId: src.id, kind: "OPENING_BALANCES", asOfDate: "2026-04-01", extraction: "AI_EXTRACTED", label: "Receipts batch",
      rows: [{ account_code: "1101", debit: "50", source_ref: "receipt 1" }, { account_code: "2101", credit: "50", source_ref: "receipt 2" }] }));
    expect(r.summary).toMatchObject({ valid: 2, balanced: true });
    await expectErr(tx(a, (t) => approveImport(t, a, r.batch.id)), "import_needs_review");
    await expect(tx(a, (t) => t.importBatch.update({ where: { id: r.batch.id }, data: { status: "APPROVED" } }))).rejects.toThrow(); // DB backstop
    await tx(h, (t) => reviewImport(t, h, r.batch.id));
    await expectErr(tx(h, (t) => approveImport(t, h, r.batch.id)), "import_review_approve_same_person");
    await tx(a, (t) => approveImport(t, a, r.batch.id));
  });

  it("never invents missing values: blank date, amount or account are errors, not defaults", async () => {
    const { a } = await activePartnership("NoInvent");
    const src = await tx(a, (t) => registerSource(t, a, { kind: "HANDWRITTEN_TRANSCRIBED", name: "Synthetic notebook" }));
    const r = await tx(a, (t) => stageManual(t, a, { sourceId: src.id, kind: "HISTORICAL_TRANSACTIONS", asOfDate: null, extraction: "HUMAN_TRANSCRIPTION", label: "Notebook p.1",
      rows: [{ reference: "N1", account_code: "1101", debit: "10" }, { date: "01-05-2026", reference: "N1", account_code: "", credit: "10" }, { date: "01-05-2026", reference: "N2", account_code: "1101" }] }));
    const rows = await tx(a, (t) => t.importRow.findMany({ where: { batchId: r.batch.id }, orderBy: { rowNo: "asc" } }));
    expect(rows.map((x) => x.errors)).toEqual([["import_err_date"], ["import_err_account_missing"], ["import_err_one_side"]]);
    expect(rows.every((x) => x.status === "ERROR")).toBe(true);
  });

  it("the same record from two sources is flagged, never merged, and cannot be posted twice", async () => {
    const { a } = await activePartnership("TwoSources");
    const s1 = await tx(a, (t) => registerSource(t, a, { kind: "TALLY_EXPORT", name: "Synthetic Tally export" }));
    const s2 = await tx(a, (t) => registerSource(t, a, { kind: "BANK_STATEMENT", name: "Synthetic bank statement" }));
    const b1 = await tx(a, (t) => stageImport(t, a, { sourceId: s1.id, kind: "OPENING_BALANCES", fileName: "tally.csv", asOfDate: "2026-04-01", bytes: ob(["1101,900,,,", "2101,,900,,"]) }));
    const b2 = await tx(a, (t) => stageImport(t, a, { sourceId: s2.id, kind: "OPENING_BALANCES", fileName: "bank.csv", asOfDate: "2026-04-01", bytes: ob(["1101,900,,,from bank", "2101,,900,,"]) }));
    expect(b2.summary.possibleDuplicates).toBe(2);
    expect(await tx(a, (t) => t.importBatch.count({ where: { status: { not: "CANCELLED" } } }))).toBe(2); // not merged
    await expectErr(tx(a, (t) => approveImport(t, a, b2.batch.id)), "import_possible_duplicates");
    await tx(a, (t) => archiveImport(t, a, b2.batch.id, "same figures as the Tally export"));
    await tx(a, (t) => approveImport(t, a, b1.batch.id, { acknowledgePossibleDuplicates: true }));
    await tx(a, (t) => setPolicy(t, a, "migration.strategy", { strategy: "OPENING_AT_CUTOVER", cutoverDate: "2026-04-01", sourceDescription: "synthetic", approvedByName: "Test Owner" }, "2026-04-01"));
    await tx(a, (t) => commitImport(t, a, b1.batch.id));
    await expectErr(tx(a, (t) => commitImport(t, a, b1.batch.id)), "import_not_approved");
    await expect(tx(a, (t) => t.importBatch.update({ where: { id: b2.batch.id }, data: { status: "VALIDATED" } }))).rejects.toThrow(/archived/u);
    expect(await tx(a, (t) => t.journalEntry.count({ where: { voucherType: "OPENING" } }))).toBe(1);
  });

  it("unbalanced opening balances cannot be approved; openings cannot overlap earlier entries; full-history strategy refuses openings", async () => {
    const { a, cash, expense } = await activePartnership("Overlap");
    const src = await tx(a, (t) => registerSource(t, a, { kind: "CSV", name: "Synthetic csv" }));
    const bad = await tx(a, (t) => stageImport(t, a, { sourceId: src.id, kind: "OPENING_BALANCES", fileName: "bad.csv", asOfDate: "2026-05-01", bytes: ob(["1101,100,,,", "2101,,90,,"]) }));
    await expectErr(tx(a, (t) => approveImport(t, a, bad.batch.id)), "import_not_balanced");
    await tx(a, (t) => cancelImport(t, a, bad.batch.id));
    const v = await tx(a, (t) => createDraft(t, a, { intent: "MONEY_OUT", payload: { voucherDate: "2026-04-10", amount: "5", moneyAccountId: cash, otherAccountId: expense } }));
    await tx(a, (t) => postVoucher(t, a, v.id));
    const good = await tx(a, (t) => stageImport(t, a, { sourceId: src.id, kind: "OPENING_BALANCES", fileName: "good.csv", asOfDate: "2026-05-01", bytes: ob(["1101,100,,,", "2101,,100,,"]) }));
    await tx(a, (t) => approveImport(t, a, good.batch.id));
    await tx(a, (t) => setPolicy(t, a, "migration.strategy", { strategy: "FULL_HISTORY", cutoverDate: "2026-05-01", sourceDescription: "synthetic", approvedByName: "Test Owner" }, "2026-04-01"));
    await expectErr(tx(a, (t) => commitImport(t, a, good.batch.id)), "import_strategy_mismatch");
    await tx(a, (t) => setPolicy(t, a, "migration.strategy", { strategy: "OPENING_AT_CUTOVER", cutoverDate: "2026-05-01", sourceDescription: "synthetic", approvedByName: "Test Owner" }, "2026-04-02"));
    await expectErr(tx(a, (t) => commitImport(t, a, good.batch.id)), "import_overlap_existing_entries");
  });
});

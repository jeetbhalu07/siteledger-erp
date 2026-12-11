/**
 * Authorization matrix: every mutating server action × every built-in role.
 * Runs the real actions (defineAction → Zod → permission → step-up → RLS transaction)
 * with only the cookie/session lookup replaced by a test context.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { RequestContext } from "@/server/auth/session";

const current: { ctx: RequestContext | null } = { ctx: null };
vi.mock("@/server/auth/session", () => ({ getRequestContext: async () => current.ctx, getCurrentSession: async () => current.ctx?.session ?? null }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": "vitest", "x-request-id": "authz" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const { createUserAction, updateMembershipAction, setMembershipActiveAction, resetPasswordAction, setMembershipSitesAction, searchPeopleAction } =
  await import("@/features/users/actions");
const { updateOrganizationAction, setOrganizationLogoAction } = await import("@/features/organization/actions");
const { verifyAuditChainAction } = await import("@/features/audit/actions");
const { setUiModeAction, switchOrganizationAction } = await import("@/features/account/actions");
const biz = await import("@/features/business/actions");
const acc = await import("@/features/accounting/actions");
const par = await import("@/features/parties/actions");
const sit = await import("@/features/sites/actions");
const cat = await import("@/features/categories/actions");
const bud = await import("@/features/budgets/actions");
const att = await import("@/features/attachments/actions");
const apr = await import("@/features/approvals/actions");
const rec = await import("@/features/recurring/actions");
const csh = await import("@/features/cash/actions");
const off = await import("@/features/offline/actions");
const { addMember, contextFor, createOrg, ownerDb } = await import("../support/fixtures");

const ROLES = ["super_admin", "owner", "accountant", "site_supervisor", "data_entry", "read_only"] as const;
type Role = (typeof ROLES)[number];

/** Expected access, written out explicitly (docs/09 permission matrix). */
const MATRIX: { name: string; allowed: Role[]; call: () => Promise<{ ok: boolean; error?: { code: string } }> }[] = [
  { name: "create user", allowed: ["super_admin", "owner"], call: () => createUserAction({ name: "Matrix Person", email: `m-${randomUUID()}@example.test`, roleKeys: ["no_such_role"], allSites: false }) },
  { name: "change roles", allowed: ["super_admin", "owner"], call: () => updateMembershipAction({ membershipId: randomUUID(), roleKeys: ["read_only"], allSites: false }) },
  { name: "activate/deactivate", allowed: ["super_admin", "owner"], call: () => setMembershipActiveAction({ membershipId: randomUUID(), active: false }) },
  { name: "reset password", allowed: ["super_admin", "owner"], call: () => resetPasswordAction({ membershipId: randomUUID() }) },
  { name: "site access", allowed: ["super_admin", "owner"], call: () => setMembershipSitesAction({ membershipId: randomUUID(), siteIds: [] }) },
  { name: "search people", allowed: ["super_admin", "owner", "accountant"], call: () => searchPeopleAction({ q: "zzz" }) },
  { name: "update organization", allowed: ["super_admin", "owner"], call: () => updateOrganizationAction({ name: "Matrix Org", nameGu: "", defaultLocale: "en" }) },
  { name: "set logo", allowed: ["super_admin", "owner"], call: () => setOrganizationLogoAction({ attachmentId: randomUUID() }) },
  { name: "verify audit chain", allowed: ["super_admin", "owner", "accountant"], call: () => verifyAuditChainAction({}) },
  { name: "advanced mode", allowed: ["super_admin", "owner", "accountant"], call: () => setUiModeAction({ mode: "advanced" }) },
  // Phase 1 business setup (docs/09 permission matrix). Inputs keep the org undecided, so nothing financial happens.
  { name: "business profile", allowed: ["super_admin", "owner"], call: () => biz.saveBusinessProfileAction({ legalName: "Matrix Business" }) },
  { name: "business type", allowed: ["super_admin", "owner"], call: () => biz.setLegalStructureAction({ legalStructure: "UNDECIDED" }) },
  { name: "save stakeholder", allowed: ["super_admin", "owner"], call: () => biz.saveStakeholderAction({ name: "Matrix Owner", role: "TO_BE_CONFIRMED" }) },
  { name: "confirm stakeholder", allowed: ["super_admin", "owner"], call: () => biz.confirmStakeholderAction({ id: randomUUID() }) },
  { name: "stakeholder on/off", allowed: ["super_admin", "owner"], call: () => biz.setStakeholderActiveAction({ id: randomUUID(), active: false }) },
  { name: "GST status", allowed: ["super_admin", "owner"], call: () => biz.setGstStatusAction({ status: "UNDECIDED" }) },
  { name: "year start month", allowed: ["super_admin", "owner", "accountant"], call: () => biz.setFyStartMonthAction({ month: 4 }) },
  { name: "create year", allowed: ["super_admin", "owner", "accountant"], call: () => biz.createFiscalYearAction({ startYear: 2030 }) },
  { name: "cash/bank account", allowed: ["super_admin", "owner", "accountant"], call: () => biz.createMoneyAccountAction({ kind: "CASH", name: "Matrix cash" }) },
  { name: "create account list", allowed: ["super_admin", "owner", "accountant"], call: () => biz.provisionChartAction({ includeOptional: [] }) },
  { name: "record CA approval", allowed: ["super_admin", "owner"], call: () => biz.recordChartApprovalAction({ approvedByName: "Matrix CA", approvedOn: "2026-04-01" }) },
  { name: "register record source", allowed: ["super_admin", "owner", "accountant"], call: () => biz.registerSourceAction({ kind: "CSV", name: "Matrix source" }) },
  { name: "switch on accounts", allowed: ["super_admin", "owner"], call: () => biz.activateAccountingAction({}) },
  // Phase 1 accounting screens. Ids are random, so allowed roles reach the handler and get NOT_FOUND / VALIDATION.
  { name: "save entry", allowed: ["super_admin", "owner", "accountant", "site_supervisor", "data_entry"], call: () => acc.saveEntryAction({ intent: "MONEY_IN", payload: {}, clientKey: randomUUID(), finish: false }) },
  { name: "change draft", allowed: ["super_admin", "owner", "accountant", "site_supervisor", "data_entry"], call: () => acc.updateEntryAction({ id: randomUUID(), version: 1, payload: {}, finish: false }) },
  { name: "send for approval", allowed: ["super_admin", "owner", "accountant", "site_supervisor", "data_entry"], call: () => acc.submitEntryAction({ id: randomUUID() }) },
  { name: "approve entry", allowed: ["super_admin", "owner", "accountant"], call: () => acc.approveEntryAction({ id: randomUUID() }) },
  { name: "return entry", allowed: ["super_admin", "owner", "accountant"], call: () => acc.returnEntryAction({ id: randomUUID(), reason: "Matrix check" }) },
  { name: "cancel entry", allowed: ["super_admin", "owner", "accountant", "site_supervisor", "data_entry"], call: () => acc.cancelEntryAction({ id: randomUUID(), reason: "Matrix check" }) },
  { name: "record entry", allowed: ["super_admin", "owner", "accountant"], call: () => acc.postEntryAction({ id: randomUUID() }) },
  { name: "undo entry", allowed: ["super_admin", "owner", "accountant"], call: () => acc.reverseEntryAction({ id: randomUUID(), reason: "Matrix check", reversalDate: "2026-04-01" }) },
  { name: "delete draft", allowed: ["super_admin", "owner", "accountant", "site_supervisor", "data_entry"], call: () => acc.deleteDraftAction({ id: randomUUID() }) },
  { name: "save account", allowed: ["super_admin", "owner", "accountant"], call: () => acc.saveAccountAction({ id: randomUUID(), code: "M1", name: "Matrix account", nameGu: "", groupKey: "admin_overhead", parentId: "", description: "", isGroup: false }) },
  { name: "account on/off", allowed: ["super_admin", "owner", "accountant"], call: () => acc.setAccountStatusAction({ id: randomUUID(), active: false }) },
  { name: "lock month", allowed: ["super_admin", "owner", "accountant"], call: () => acc.lockPeriodAction({ periodId: randomUUID() }) },
  { name: "reopen month", allowed: ["super_admin", "owner", "accountant"], call: () => acc.reopenPeriodAction({ periodId: randomUUID(), reason: "Matrix check" }) },
  { name: "stage typed rows", allowed: ["super_admin", "owner", "accountant"], call: () => acc.stageManualAction({ sourceId: randomUUID(), kind: "HISTORICAL_TRANSACTIONS", extraction: "MANUAL_ENTRY", label: "Matrix rows", asOfDate: null, rows: [{ date: "2026-04-01" }] }) },
  { name: "change columns", allowed: ["super_admin", "owner", "accountant"], call: () => acc.remapImportAction({ id: randomUUID(), mapping: {} }) },
  { name: "mark rows checked", allowed: ["super_admin", "owner", "accountant"], call: () => acc.reviewImportAction({ id: randomUUID() }) },
  { name: "approve batch", allowed: ["super_admin", "owner"], call: () => acc.approveImportAction({ id: randomUUID(), acknowledgePossibleDuplicates: false }) },
  { name: "record batch", allowed: ["super_admin", "owner"], call: () => acc.commitImportAction({ id: randomUUID() }) },
  { name: "cancel batch", allowed: ["super_admin", "owner", "accountant"], call: () => acc.cancelImportAction({ id: randomUUID() }) },
  { name: "archive batch", allowed: ["super_admin", "owner", "accountant"], call: () => acc.archiveImportAction({ id: randomUUID(), reason: "Matrix check" }) },
  // Phase 2 parties and sites. Random ids: allowed roles reach the handler and get NOT_FOUND / VALIDATION.
  { name: "add party", allowed: ["super_admin", "owner", "accountant", "data_entry"], call: () => par.createPartyAction({ name: "Matrix Party", kinds: ["OTHER"] }) },
  { name: "change party", allowed: ["super_admin", "owner", "accountant", "data_entry"], call: () => par.updatePartyAction({ id: randomUUID(), version: 1, data: { name: "Matrix Party", kinds: ["OTHER"] } }) },
  { name: "party on/off", allowed: ["super_admin", "owner", "accountant", "data_entry"], call: () => par.setPartyActiveAction({ id: randomUUID(), active: false }) },
  { name: "add site", allowed: ["super_admin", "owner"], call: () => sit.createSiteAction({ code: `M-${randomUUID().slice(0, 8)}`, name: "Matrix site" }) },
  { name: "change site", allowed: ["super_admin", "owner"], call: () => sit.updateSiteAction({ id: randomUUID(), version: 1, data: { code: "M-1", name: "Matrix site" } }) },
  { name: "site status", allowed: ["super_admin", "owner"], call: () => sit.changeSiteStatusAction({ id: randomUUID(), version: 1, to: "ACTIVE" }) },
  { name: "site progress", allowed: ["super_admin", "owner", "site_supervisor"], call: () => sit.recordProgressAction({ siteId: randomUUID(), asOf: "2026-04-01", progressPct: "10" }) },
  { name: "site milestone", allowed: ["super_admin", "owner", "site_supervisor"], call: () => sit.saveMilestoneAction({ siteId: randomUUID(), title: "Matrix milestone" }) },
  { name: "change order", allowed: ["super_admin", "owner"], call: () => sit.addChangeOrderAction({ siteId: randomUUID(), number: "CO-1", description: "Matrix work", amount: "10" }) },
  { name: "decide change order", allowed: ["super_admin", "owner"], call: () => sit.decideChangeOrderAction({ id: randomUUID(), status: "REJECTED", decidedOn: "2026-04-01" }) },
  { name: "add site photo", allowed: ["super_admin", "owner", "site_supervisor"], call: () => sit.linkSiteFileAction({ siteId: randomUUID(), attachmentId: randomUUID(), kind: "PHOTO" }) },
  { name: "remove site file", allowed: ["super_admin", "owner"], call: () => sit.archiveSiteFileAction({ siteId: randomUUID(), attachmentId: randomUUID(), reason: "Matrix check" }) },
  // Phase 2 categories, budgets and quick entry. Random ids: allowed roles reach the handler and get NOT_FOUND / VALIDATION.
  { name: "save cost head", allowed: ["super_admin", "owner", "accountant"], call: () => cat.saveCostHeadAction({ code: `M${randomUUID().slice(0, 6).toUpperCase()}`, name: "Matrix head", kind: "LABOUR" }) },
  { name: "cost head on/off", allowed: ["super_admin", "owner", "accountant"], call: () => cat.setCostHeadActiveAction({ id: randomUUID(), active: false }) },
  { name: "save category", allowed: ["super_admin", "owner", "accountant"], call: () => cat.saveCategoryAction({ name: "Matrix category", direction: "OUT", accountId: randomUUID(), requiresSite: false, restricted: false }) },
  { name: "approve category", allowed: ["super_admin", "owner"], call: () => cat.approveCategoryAction({ id: randomUUID() }) },
  { name: "category on/off", allowed: ["super_admin", "owner", "accountant"], call: () => cat.setCategoryActiveAction({ id: randomUUID(), active: false }) },
  { name: "category order", allowed: ["super_admin", "owner", "accountant"], call: () => cat.moveCategoryAction({ id: randomUUID(), to: "up" }) },
  { name: "starter categories", allowed: ["super_admin", "owner", "accountant"], call: () => cat.addStarterCategoriesAction({ keys: ["material"] }) },
  { name: "quick entry", allowed: ["super_admin", "owner", "accountant", "site_supervisor", "data_entry"], call: () => acc.saveQuickEntryAction({ intent: "MONEY_OUT", payload: {}, clientKey: randomUUID(), finish: false, confirmDuplicate: false }) },
  { name: "prepare budget", allowed: ["super_admin", "owner", "accountant"], call: () => bud.saveBudgetDraftAction({ siteId: randomUUID(), effectiveFrom: "2026-04-01", lines: [{ costHeadId: randomUUID(), amount: "10" }] }) },
  { name: "send budget", allowed: ["super_admin", "owner", "accountant"], call: () => bud.submitBudgetAction({ id: randomUUID() }) },
  { name: "take back budget", allowed: ["super_admin", "owner", "accountant"], call: () => bud.withdrawBudgetAction({ id: randomUUID() }) },
  { name: "decide budget", allowed: ["super_admin", "owner"], call: () => bud.decideBudgetAction({ id: randomUUID(), approve: true }) },
  { name: "budget warning levels", allowed: ["super_admin", "owner"], call: () => bud.setBudgetThresholdsAction({ warnPct: 80, overPct: 100 }) },
  // Phase 2 Package 3: documents, approval rules, recurring entries. Random ids: allowed roles get NOT_FOUND / VALIDATION.
  { name: "attach document", allowed: ["super_admin", "owner", "accountant", "site_supervisor", "data_entry"], call: () => att.linkEntryDocumentsAction({ voucherId: randomUUID(), attachmentIds: [randomUUID()] }) },
  { name: "remove document", allowed: ["super_admin", "owner", "accountant", "site_supervisor", "data_entry"], call: () => att.removeEntryDocumentAction({ voucherId: randomUUID(), attachmentId: randomUUID(), reason: "Matrix check" }) },
  { name: "save approval rule", allowed: ["super_admin", "owner"], call: () => apr.saveApprovalRuleAction({ id: randomUUID(), version: 1, name: "Matrix rule", requireDocument: false }) },
  { name: "approval rule on/off", allowed: ["super_admin", "owner"], call: () => apr.setApprovalRuleActiveAction({ id: randomUUID(), version: 1, active: false }) },
  { name: "save recurring entry", allowed: ["super_admin", "owner", "accountant"], call: () => rec.saveRecurringTemplateAction({ id: randomUUID(), version: 1, name: "Matrix rent", intent: "MONEY_OUT", payload: { amount: "10", categoryId: randomUUID(), paymentMode: "CASH", moneyAccountId: randomUUID() }, frequency: "MONTHLY", dayOfMonth: 1, weekday: null, startDate: "2026-04-01" }) },
  { name: "recurring pause/resume", allowed: ["super_admin", "owner", "accountant"], call: () => rec.setRecurringStatusAction({ id: randomUUID(), version: 1, status: "PAUSED" }) },
  { name: "make recurring drafts", allowed: ["super_admin", "owner", "accountant"], call: () => rec.runRecurringNowAction({ id: randomUUID() }) },
  // Phase 2 Package 4: supervisor cash and day-end cash counts. Allowed roles get NOT_FOUND / VALIDATION / not-active errors.
  // Package 5: the queued item names the signed-in person as its owner (a mismatch is refused separately).
  { name: "send entry saved offline", allowed: ["super_admin", "owner", "accountant", "site_supervisor", "data_entry"], call: () => off.syncOfflineEntryAction({ clientKey: randomUUID(), intent: "MONEY_OUT", payload: {}, attachmentIds: [], owner: { userId: current.ctx!.auth.userId, orgId: current.ctx!.auth.orgId }, confirmDuplicate: false }) },
  { name: "add supervisor cash", allowed: ["super_admin", "owner", "accountant"], call: () => csh.createCustodyAccountAction({ membershipId: randomUUID(), name: "Matrix cash" }) },
  { name: "supervisor cash on/off", allowed: ["super_admin", "owner"], call: () => csh.setCustodyPolicyAction({ enabled: true }) },
  { name: "count cash", allowed: ["super_admin", "owner", "accountant", "site_supervisor"], call: () => csh.submitDayCloseAction({ accountId: randomUUID(), date: "2026-04-01", counted: "0", fingerprint: "0|0|0", explanation: null, notes: null, attachmentIds: [] }) },
  { name: "review cash count", allowed: ["super_admin", "owner", "accountant"], call: () => csh.reviewDayCloseAction({ id: randomUUID(), note: null }) },
  { name: "reopen cash count", allowed: ["super_admin", "owner", "accountant"], call: () => csh.reopenDayCloseAction({ id: randomUUID(), reason: "Matrix check" }) },
];

let orgId: string;
const contexts = new Map<Role, RequestContext>();

beforeAll(async () => {
  const { org } = await createOrg("Matrix");
  orgId = org.id;
  for (const role of ROLES) {
    const m = await addMember(orgId, [role], { totp: true });
    contexts.set(role, await contextFor(orgId, m.user.id, { stepUp: true }));
  }
});
afterAll(async () => {
  current.ctx = null;
  await ownerDb.$disconnect();
});

describe("authorization matrix", () => {
  for (const row of MATRIX) {
    for (const role of ROLES) {
      const allowed = row.allowed.includes(role);
      it(`${row.name} — ${role} → ${allowed ? "allowed" : "forbidden"}`, async () => {
        current.ctx = contexts.get(role)!;
        const r = await row.call();
        if (allowed) expect(r.error?.code).not.toBe("FORBIDDEN");
        else expect(r).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
      });
    }
  }

  it("rejects unauthenticated calls", async () => {
    current.ctx = null;
    expect(await verifyAuditChainAction({})).toMatchObject({ ok: false, error: { code: "UNAUTHENTICATED" } });
  });

  it("requires a recent password confirmation for sensitive actions", async () => {
    const admin = contexts.get("super_admin")!;
    current.ctx = { ...admin, auth: { ...admin.auth, stepUpAt: null } };
    const r = await createUserAction({ name: "Step Up", email: `s-${randomUUID()}@example.test`, roleKeys: ["read_only"], allSites: false });
    expect(r).toMatchObject({ ok: false, error: { code: "STEP_UP_REQUIRED" } });
    current.ctx = { ...admin, auth: { ...admin.auth, stepUpAt: new Date(Date.now() - 11 * 60_000) } };
    expect(await resetPasswordAction({ membershipId: randomUUID() })).toMatchObject({ ok: false, error: { code: "STEP_UP_REQUIRED" } });
    expect(await biz.activateAccountingAction({})).toMatchObject({ ok: false, error: { code: "STEP_UP_REQUIRED" } });
    expect(await biz.recordChartApprovalAction({ approvedByName: "Matrix CA", approvedOn: "2026-04-01" })).toMatchObject({ ok: false, error: { code: "STEP_UP_REQUIRED" } });
  });

  it("blocks everything except account setup until the password is changed and 2FA is enrolled", async () => {
    const admin = contexts.get("super_admin")!;
    current.ctx = { ...admin, session: { ...admin.session, user: { ...admin.session.user, mustChangePassword: true } } };
    expect(await verifyAuditChainAction({})).toMatchObject({ ok: false, error: { code: "PASSWORD_CHANGE_REQUIRED" } });
    current.ctx = { ...admin, mfaSetupRequired: true };
    expect(await verifyAuditChainAction({})).toMatchObject({ ok: false, error: { code: "MFA_SETUP_REQUIRED" } });
  });

  it("accepts blank optional fields exactly as the browser forms send them (null)", async () => {
    current.ctx = contexts.get("owner")!;
    const src = await biz.registerSourceAction({ kind: "EXCEL", name: "Blank fields", description: null, coversFrom: null, coversTo: null, custodian: null });
    expect(src.ok).toBe(true);
    const person = await biz.saveStakeholderAction({ name: "Blank Person", role: "TO_BE_CONFIRMED", nameGu: null, phone: null, email: null, ownershipPct: null, agreedCapital: null, linkedUserId: null });
    expect(person.ok).toBe(true);
    const profile = await biz.saveBusinessProfileAction({ legalName: "Blank Business", tradeName: null, pan: null, pincode: null, email: null });
    expect(profile.ok).toBe(true);
  });

  it("validates input on the server", async () => {
    current.ctx = contexts.get("super_admin")!;
    const r = await createUserAction({ name: "", email: "not-an-email", roleKeys: [], allSites: "yes" });
    expect(r).toMatchObject({ ok: false, error: { code: "VALIDATION" } });
    if (!r.ok) expect(Object.keys(r.error.fieldErrors ?? {})).toEqual(expect.arrayContaining(["name", "email", "roleKeys", "allSites"]));
  });

  it("cannot act on another organization's records even with a valid id", async () => {
    const other = await createOrg("Matrix Other");
    const victim = await addMember(other.org.id, ["read_only"]);
    current.ctx = contexts.get("super_admin")!;
    expect(await setMembershipActiveAction({ membershipId: victim.membership.id, active: false })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect(await resetPasswordAction({ membershipId: victim.membership.id })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect(await switchOrganizationAction({ orgId: other.org.id })).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    const after = await ownerDb.membership.findUniqueOrThrow({ where: { id: victim.membership.id } });
    expect(after.isActive).toBe(true);
  });

  it("creates a user with a temporary password and audits it", async () => {
    current.ctx = contexts.get("owner")!;
    const email = `new-${randomUUID()}@example.test`;
    const r = await createUserAction({ name: "New Person", email, roleKeys: ["data_entry"], allSites: false });
    expect(r).toMatchObject({ ok: true, data: { existingAccount: false } });
    if (!r.ok) return;
    expect(r.data.tempPassword).toMatch(/^[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}$/u);
    const u = await ownerDb.user.findUniqueOrThrow({ where: { email } });
    expect(u.mustChangePassword).toBe(true);
    expect(u.passwordHash).not.toContain(r.data.tempPassword!);
    const audit = await ownerDb.auditLog.findFirst({ where: { chainKey: orgId, action: "user.create" } });
    expect(audit).not.toBeNull();
    expect(JSON.stringify(audit!.after)).not.toContain(r.data.tempPassword!);
  });

  it("reports a duplicate mobile number as a field error", async () => {
    current.ctx = contexts.get("owner")!;
    const phone = `98${String(Date.now()).slice(-8)}`;
    const first = await createUserAction({ name: "Phone One", email: `p1-${randomUUID()}@example.test`, phone, roleKeys: ["read_only"], allSites: false });
    expect(first.ok).toBe(true);
    const second = await createUserAction({ name: "Phone Two", email: `p2-${randomUUID()}@example.test`, phone: `+91${phone}`, roleKeys: ["read_only"], allSites: false });
    expect(second).toMatchObject({ ok: false, error: { code: "CONFLICT", fieldErrors: { phone: ["users.phoneTaken"] } } });
  });

  it("keeps at least one active Super Admin", async () => {
    const owner = contexts.get("owner")!;
    current.ctx = owner;
    const admins = await ownerDb.membershipRole.findMany({ where: { organizationId: orgId, role: { key: "super_admin" } }, include: { membership: true } });
    const others = admins.filter((a) => a.membership.userId !== owner.auth.userId);
    // Deactivate all but one, then the last one must be refused.
    const results = [];
    for (const a of others) results.push(await setMembershipActiveAction({ membershipId: a.membershipId, active: false }));
    expect(results.at(-1)).toMatchObject({ ok: false, error: { messageKey: "users.lastAdmin" } });
  });
});

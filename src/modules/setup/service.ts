import "server-only";
import type { Tx } from "@/server/db";
import { recordAudit } from "@/server/audit/service";
import { AppError } from "@/server/authz/errors";
import type { LegalStructure } from "@/generated/prisma/enums";
import Decimal from "decimal.js";
import { istDateString } from "@/lib/dates";
import type { Actor } from "@/modules/ledger/service";
import { POLICIES, isPolicyKey, type GateKey, type PolicyKey, type PolicyValue } from "./policy-registry";
import { ownerSchema, profileSchema, type OwnerInput, type ProfileInput } from "./schemas";

const day = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);

export function auditBase(a: Actor) {
  return { orgId: a.orgId, actorUserId: a.userId, ip: a.ip ?? null, userAgent: a.userAgent ?? null, requestId: a.requestId ?? null };
}

// ───────────────────────── Policies (effective-dated) ─────────────────────────

/** The value in force on `asOf` (default: today in India), or null when the organization has not decided. */
export async function getPolicy<K extends PolicyKey>(tx: Tx, orgId: string, key: K, asOf?: string): Promise<PolicyValue<K> | null> {
  const row = await tx.policySetting.findFirst({
    where: { organizationId: orgId, key, effectiveFrom: { lte: day(asOf ?? istDateString(new Date())) } },
    orderBy: { effectiveFrom: "desc" },
  });
  if (!row) return null;
  const parsed = POLICIES[key].schema.safeParse(row.value);
  return parsed.success ? (parsed.data as PolicyValue<K>) : null;
}

/** Latest row regardless of date (for setup review screens). */
export async function getLatestPolicy<K extends PolicyKey>(tx: Tx, orgId: string, key: K) {
  const row = await tx.policySetting.findFirst({ where: { organizationId: orgId, key }, orderBy: { effectiveFrom: "desc" } });
  if (!row) return null;
  const parsed = POLICIES[key].schema.safeParse(row.value);
  return parsed.success ? { value: parsed.data as PolicyValue<K>, effectiveFrom: row.effectiveFrom.toISOString().slice(0, 10), lockedAt: row.lockedAt } : null;
}

export async function setPolicy(tx: Tx, actor: Actor, key: string, rawValue: unknown, effectiveFrom: string, reason?: string | null) {
  if (!isPolicyKey(key) || key === "accounting.activation") throw new AppError("VALIDATION", "setup_policy_unknown");
  const parsed = POLICIES[key].schema.safeParse(rawValue);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.issues[0]?.message?.startsWith("gstin") ? `setup_${parsed.error.issues[0].message}` : "VALIDATION");
  if (POLICIES[key].lockOnActivation && (await isActivated(tx, actor.orgId))) throw new AppError("CONFLICT", "setup_locked_after_activation");
  if (key === "tax.gst.registration" && parsed.data && typeof parsed.data === "object" && "gstin" in parsed.data) {
    const profile = await tx.businessProfile.findUnique({ where: { organizationId: actor.orgId } });
    if (profile?.pan && parsed.data.gstin.slice(2, 12) !== profile.pan) throw new AppError("VALIDATION", "setup_gstin_pan_mismatch");
  }
  if (key === "coa.templateApproval") {
    const v = parsed.data as PolicyValue<"coa.templateApproval">;
    const provisioned = await tx.policySetting.findFirst({ where: { organizationId: actor.orgId, key: "coa.provisioned" } });
    const p = provisioned?.value as { templateKey?: string; templateVersion?: string } | undefined;
    if (!p || p.templateKey !== v.templateKey || p.templateVersion !== v.templateVersion) throw new AppError("CONFLICT", "setup_coa_not_provisioned");
  }
  return writePolicy(tx, actor, key, parsed.data, effectiveFrom, reason ?? null);
}

/** Internal writer (also used for system-recorded keys such as coa.provisioned). */
export async function writePolicy(tx: Tx, actor: Actor, key: string, value: unknown, effectiveFrom: string, reason: string | null) {
  const existing = await tx.policySetting.findUnique({
    where: { organizationId_key_effectiveFrom: { organizationId: actor.orgId, key, effectiveFrom: day(effectiveFrom) } },
  });
  const before = existing ? existing.value : null;
  const row = existing
    ? await tx.policySetting.update({ where: { id: existing.id }, data: { value: value as object, changedById: actor.userId, reason } })
    : await tx.policySetting.create({
        data: { organizationId: actor.orgId, key, value: value as object, effectiveFrom: day(effectiveFrom), changedById: actor.userId, reason },
      });
  await recordAudit(tx, { ...auditBase(actor), action: "policy.set", entity: "policy_setting", entityId: row.id, before: { key, value: before }, after: { key, value, effectiveFrom, reason } });
  return row;
}

export async function isActivated(tx: Tx, orgId: string): Promise<boolean> {
  return (await tx.policySetting.count({ where: { organizationId: orgId, key: "accounting.activation" } })) > 0;
}

// ───────────────────────── Profile & legal structure ─────────────────────────

export async function getProfile(tx: Tx, orgId: string) {
  return tx.businessProfile.findUnique({ where: { organizationId: orgId } });
}

export async function saveProfile(tx: Tx, actor: Actor, raw: ProfileInput) {
  const input = profileSchema.parse(raw);
  const before = await getProfile(tx, actor.orgId);
  const row = await tx.businessProfile.upsert({
    where: { organizationId: actor.orgId },
    create: { organizationId: actor.orgId, ...input, updatedById: actor.userId },
    update: { ...input, updatedById: actor.userId },
  });
  await recordAudit(tx, { ...auditBase(actor), action: "business.profile.save", entity: "business_profile", entityId: actor.orgId, before, after: row });
  return row;
}

export async function setLegalStructure(tx: Tx, actor: Actor, legalStructure: LegalStructure) {
  if (await isActivated(tx, actor.orgId)) throw new AppError("CONFLICT", "setup_locked_after_activation");
  if ((await tx.account.count({ where: { organizationId: actor.orgId } })) > 0) throw new AppError("CONFLICT", "setup_structure_after_coa");
  const before = await getProfile(tx, actor.orgId);
  const row = await tx.businessProfile.upsert({
    where: { organizationId: actor.orgId },
    create: { organizationId: actor.orgId, legalStructure, updatedById: actor.userId },
    update: { legalStructure, updatedById: actor.userId },
  });
  await recordAudit(tx, { ...auditBase(actor), action: "business.legal_structure.set", entity: "business_profile", entityId: actor.orgId,
    before: { legalStructure: before?.legalStructure ?? null }, after: { legalStructure } });
  return row;
}

// ───────────────────────── Stakeholders (owners, partners, directors…) ─────────────────────────
// docs/stakeholder-model.md. Records start as DRAFT and can exist before the legal structure is decided.

type Decided = Exclude<LegalStructure, "UNDECIDED">;

/** Roles a CONFIRMED stakeholder may have under each decided structure. */
const ROLES_FOR: Record<Decided, readonly string[]> = {
  PROPRIETORSHIP: ["PROPRIETOR", "OTHER"],
  PARTNERSHIP: ["PARTNER", "OTHER"],
  LLP: ["DESIGNATED_PARTNER", "PARTNER", "OTHER"],
  PRIVATE_LIMITED: ["DIRECTOR", "SHAREHOLDER", "OTHER"],
};

/** Roles that get per-person accounts from the chart template. Shareholders share one share-capital account. */
export const ACCOUNT_ROLES: Record<Decided, readonly string[]> = {
  PROPRIETORSHIP: ["PROPRIETOR"],
  PARTNERSHIP: ["PARTNER"],
  LLP: ["DESIGNATED_PARTNER", "PARTNER"],
  PRIVATE_LIMITED: ["DIRECTOR"],
};

export function isDecided(s: LegalStructure | null | undefined): s is Decided {
  return !!s && s !== "UNDECIDED";
}

export function ownerRolesFor(structure: LegalStructure | null) {
  return isDecided(structure) ? ["TO_BE_CONFIRMED", ...ROLES_FOR[structure]] : ["TO_BE_CONFIRMED"];
}

export async function listOwners(tx: Tx, orgId: string) {
  return tx.businessOwner.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: "asc" } });
}

const FINANCIAL_FIELDS = ["role", "ownershipPct", "profitSharePct", "lossSharePct", "agreedCapital"] as const;

export async function saveOwner(tx: Tx, actor: Actor, raw: OwnerInput) {
  const input = ownerSchema.parse(raw);
  const profile = await getProfile(tx, actor.orgId);
  const structure = profile?.legalStructure ?? null;
  if (!ownerRolesFor(structure).includes(input.role)) throw new AppError("VALIDATION", "setup_owner_role_mismatch", { role: ["setup_owner_role_mismatch"] });
  const data = {
    name: input.name, nameGu: input.nameGu, role: input.role, phone: input.phone, email: input.email, address: input.address,
    effectiveFrom: input.effectiveFrom ? new Date(`${input.effectiveFrom}T00:00:00.000Z`) : null,
    effectiveTo: input.effectiveTo ? new Date(`${input.effectiveTo}T00:00:00.000Z`) : null,
    ownershipPct: input.ownershipPct, profitSharePct: input.profitSharePct, lossSharePct: input.lossSharePct, agreedCapital: input.agreedCapital,
    managementAuthority: input.managementAuthority, financialAuthority: input.financialAuthority, linkedUserId: input.linkedUserId, notes: input.notes,
  };
  if (input.id) {
    const before = await tx.businessOwner.findFirst({ where: { id: input.id, organizationId: actor.orgId } });
    if (!before) throw new AppError("NOT_FOUND");
    const changesFinancial = FINANCIAL_FIELDS.some((k) => String(before[k] ?? "") !== String(data[k] ?? ""));
    if (changesFinancial && before.recordStatus === "CONFIRMED" && (await isActivated(tx, actor.orgId))) throw new AppError("CONFLICT", "setup_owner_after_activation");
    // Changing the role of a confirmed record sends it back to draft for re-confirmation.
    const recordStatus = before.recordStatus === "CONFIRMED" && before.role !== data.role ? "DRAFT" : before.recordStatus;
    const row = await tx.businessOwner.update({ where: { id: before.id }, data: { ...data, recordStatus } });
    await recordAudit(tx, { ...auditBase(actor), action: "business.owner.update", entity: "business_owner", entityId: row.id, before, after: row });
    return row;
  }
  const row = await tx.businessOwner.create({ data: { organizationId: actor.orgId, ...data } });
  await recordAudit(tx, { ...auditBase(actor), action: "business.owner.create", entity: "business_owner", entityId: row.id, after: row });
  return row;
}

/** Marks a draft stakeholder as confirmed. Needs a decided structure and a role that fits it. */
export async function confirmOwner(tx: Tx, actor: Actor, id: string) {
  const before = await tx.businessOwner.findFirst({ where: { id, organizationId: actor.orgId } });
  if (!before) throw new AppError("NOT_FOUND");
  const structure = (await getProfile(tx, actor.orgId))?.legalStructure ?? null;
  if (!isDecided(structure)) throw new AppError("CONFLICT", "setup_structure_undecided");
  if (!ROLES_FOR[structure].includes(before.role)) throw new AppError("CONFLICT", "setup_owner_role_mismatch");
  if (before.role === "PROPRIETOR") {
    const other = await tx.businessOwner.count({ where: { organizationId: actor.orgId, isActive: true, recordStatus: "CONFIRMED", role: "PROPRIETOR", NOT: { id } } });
    if (other > 0) throw new AppError("CONFLICT", "setup_one_proprietor");
  }
  const row = await tx.businessOwner.update({ where: { id }, data: { recordStatus: "CONFIRMED" } });
  await recordAudit(tx, { ...auditBase(actor), action: "business.owner.confirm", entity: "business_owner", entityId: id, before: { recordStatus: before.recordStatus }, after: { recordStatus: "CONFIRMED", role: row.role } });
  return row;
}

export async function setOwnerActive(tx: Tx, actor: Actor, id: string, isActive: boolean) {
  const before = await tx.businessOwner.findFirst({ where: { id, organizationId: actor.orgId } });
  if (!before) throw new AppError("NOT_FOUND");
  if (!isActive && before.recordStatus === "CONFIRMED" && (await isActivated(tx, actor.orgId))) throw new AppError("CONFLICT", "setup_owner_after_activation");
  const row = await tx.businessOwner.update({ where: { id }, data: { isActive } });
  await recordAudit(tx, { ...auditBase(actor), action: isActive ? "business.owner.activate" : "business.owner.deactivate", entity: "business_owner", entityId: id, before, after: row });
  return row;
}

type OwnerLike = { role: string; isActive: boolean; recordStatus: string; profitSharePct: { toString(): string } | null; lossSharePct?: { toString(): string } | null; ownershipPct?: { toString(): string } | null };

const sumOf = (vals: ({ toString(): string } | null | undefined)[]) => vals.reduce<Decimal>((t, v) => t.plus(new Decimal(v!.toString())), new Decimal(0));

/**
 * Problems with the stakeholder register (empty = complete). Only arithmetic and role-count checks that hold for the
 * structure itself; nothing is derived (ownership ≠ capital ≠ profit share ≠ loss share).
 */
export function ownerRegisterIssues(structure: LegalStructure | null, owners: OwnerLike[]): string[] {
  const active = owners.filter((o) => o.isActive);
  if (!isDecided(structure)) return [structure === "UNDECIDED" ? "setup_structure_undecided" : "setup_structure_required"];
  const issues: string[] = [];
  if (active.some((o) => o.recordStatus !== "CONFIRMED")) issues.push("setup_issue_stakeholder_draft");
  const confirmed = active.filter((o) => o.recordStatus === "CONFIRMED");
  const inRole = (roles: string[]) => confirmed.filter((o) => roles.includes(o.role));
  if (structure === "PROPRIETORSHIP" && inRole(["PROPRIETOR"]).length !== 1) issues.push("setup_issue_one_proprietor");
  if ((structure === "PARTNERSHIP" || structure === "LLP") && inRole(["PARTNER", "DESIGNATED_PARTNER"]).length < 2) issues.push("setup_issue_two_partners");
  if (structure === "PRIVATE_LIMITED" && inRole(["DIRECTOR"]).length === 0) issues.push("setup_issue_director");
  if (structure === "PARTNERSHIP" || structure === "LLP") {
    const partners = inRole(["PARTNER", "DESIGNATED_PARTNER"]);
    if (partners.some((o) => o.profitSharePct === null)) issues.push("setup_issue_shares_missing");
    else if (partners.length && !sumOf(partners.map((o) => o.profitSharePct)).equals(100)) issues.push("setup_issue_shares_total");
    // Loss shares are optional (the deed may say losses follow profits) but are never copied from profit shares.
    const withLoss = partners.filter((o) => o.lossSharePct != null);
    if (withLoss.length && (withLoss.length !== partners.length || !sumOf(withLoss.map((o) => o.lossSharePct)).equals(100))) issues.push("setup_issue_loss_shares");
  }
  const withOwnership = confirmed.filter((o) => o.ownershipPct != null);
  if (withOwnership.length && sumOf(withOwnership.map((o) => o.ownershipPct)).gt(100)) issues.push("setup_issue_ownership_total");
  return issues;
}

// ───────────────────────── Setup status, gates, activation ─────────────────────────

export const SETUP_STEPS = ["profile", "structure", "owners", "gst", "year", "money", "accounts", "history", "review"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];
/** done · todo (nothing recorded) · undecided (explicitly "not decided yet") · optional. */
export type StepState = "done" | "todo" | "undecided" | "optional";
export type Waiting = "OWNER" | "CA";
export type StepStatus = { state: StepState; issues: string[]; waitingOn: Waiting[]; blocksActivation: boolean };

export type SetupStatus = {
  steps: Record<SetupStep, StepStatus>;
  gates: Record<GateKey, boolean>;
  activated: boolean;
  activation: { ready: boolean; missing: string[] };
  legalStructure: LegalStructure | null;
  gstStatus: string | null;
};

const REQUIRED: SetupStep[] = ["profile", "structure", "owners", "gst", "year", "money", "accounts"];

export async function getSetupStatus(tx: Tx, orgId: string): Promise<SetupStatus> {
  const [profile, owners, gst, fyMonth, fyCount, coa, approval, ownerPaid, revenue, migration, activated, moneyAccounts] = await Promise.all([
    getProfile(tx, orgId), listOwners(tx, orgId), getLatestPolicy(tx, orgId, "tax.gst.registration"), getLatestPolicy(tx, orgId, "fy.startMonth"),
    tx.fiscalYear.count({ where: { organizationId: orgId } }),
    tx.policySetting.findFirst({ where: { organizationId: orgId, key: "coa.provisioned" } }),
    getLatestPolicy(tx, orgId, "coa.templateApproval"), getLatestPolicy(tx, orgId, "owner.paidExpenseTreatment"),
    getLatestPolicy(tx, orgId, "revenue.recognition"), getLatestPolicy(tx, orgId, "migration.strategy"), isActivated(tx, orgId),
    tx.account.count({ where: { organizationId: orgId, isGroup: false, status: "ACTIVE", groupKey: { in: ["cash", "bank"] } } }),
  ]);
  const structure = profile?.legalStructure ?? null;
  const gstStatus = gst ? gst.value.status : null;
  const ownerIssues = ownerRegisterIssues(structure, owners);
  const mk = (key: SetupStep, state: StepState, issues: string[] = [], waitingOn: Waiting[] = []): StepStatus =>
    ({ state, issues: state === "done" ? [] : issues, waitingOn: state === "done" ? [] : waitingOn, blocksActivation: REQUIRED.includes(key) && state !== "done" });
  const steps: SetupStatus["steps"] = {
    profile: mk("profile", profile?.legalName ? "done" : "todo", ["setup_issue_profile"]),
    structure: mk("structure", !structure ? "todo" : structure === "UNDECIDED" ? "undecided" : "done", [structure ? "setup_structure_undecided" : "setup_structure_required"], ["OWNER", "CA"]),
    owners: mk("owners", ownerIssues.length === 0 ? "done" : "todo", ownerIssues, ["OWNER"]),
    gst: mk("gst", !gstStatus ? "todo" : gstStatus === "UNDECIDED" ? "undecided" : "done", [gstStatus ? "setup_gst_undecided" : "setup_issue_gst"], ["OWNER", "CA"]),
    year: mk("year", fyMonth && fyCount > 0 ? "done" : "todo", [!fyMonth ? "setup_issue_fy_month" : "setup_issue_fy_create"], ["OWNER"]),
    money: mk("money", moneyAccounts > 0 ? "done" : "todo", ["setup_issue_money"]),
    accounts: mk("accounts", coa && approval ? "done" : "todo", [!coa ? "setup_issue_coa" : "setup_issue_coa_approval"], coa ? ["CA"] : []),
    history: mk("history", migration ? "done" : "optional", ["setup_issue_history"], ["OWNER"]),
    review: mk("review", activated ? "done" : "todo", ["setup_issue_not_active"]),
  };
  const gates: SetupStatus["gates"] = {
    G1: !!approval && isDecided(structure), G2: !!revenue, G3: !!ownerPaid, G4: !!gstStatus && gstStatus !== "UNDECIDED", G6: !!migration,
  };
  const missing = REQUIRED.filter((s) => steps[s].state !== "done");
  return { steps, gates, activated, activation: { ready: missing.length === 0, missing }, legalStructure: structure, gstStatus };
}

/** Starts accounting: allowed only when every required step is done (incl. recorded CA approval of the chart). */
export async function activateAccounting(tx: Tx, actor: Actor) {
  const status = await getSetupStatus(tx, actor.orgId);
  if (status.activated) throw new AppError("CONFLICT", "setup_already_active");
  if (!status.activation.ready) throw new AppError("CONFLICT", "setup_not_ready");
  const today = istDateString(new Date());
  await writePolicy(tx, actor, "accounting.activation", { activatedOn: today, checklist: Object.keys(status.steps) }, today, "activation");
  // Lock the hard policies (ADR-0009): they can no longer be edited or removed.
  const lockKeys = (Object.keys(POLICIES) as PolicyKey[]).filter((k) => POLICIES[k].lockOnActivation);
  await tx.policySetting.updateMany({ where: { organizationId: actor.orgId, key: { in: [...lockKeys, "coa.provisioned"] }, lockedAt: null }, data: { lockedAt: new Date() } });
  await recordAudit(tx, { ...auditBase(actor), action: "accounting.activate", entity: "organization", entityId: actor.orgId, after: { activatedOn: today, gates: status.gates } });
  return { activatedOn: today };
}

export async function assertAccountingActive(tx: Tx, orgId: string) {
  if (!(await isActivated(tx, orgId))) throw new AppError("CONFLICT", "setup_not_active");
}

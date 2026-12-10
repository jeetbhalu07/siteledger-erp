import "server-only";
import type { Tx } from "@/server/db";
import { recordAudit } from "@/server/audit/service";
import { AppError } from "@/server/authz/errors";
import type { Actor } from "@/modules/ledger/service";
import { ensureBusinessBook } from "@/modules/ledger/service";
import { ACCOUNT_ROLES, auditBase, getLatestPolicy, getProfile, isDecided, listOwners, writePolicy } from "@/modules/setup/service";
import { istDateString } from "@/lib/dates";
import { ACCOUNT_GROUPS, groupClass, isGroupKey, type AccountGroupKey } from "./groups";
import { CHART_TEMPLATES, applicableAccounts, type OwnerAccountKind } from "./templates";

export function ownerRole(kind: OwnerAccountKind, ownerId: string) {
  return `OWNER_${kind}:${ownerId}`;
}

/**
 * Creates the draft chart for the organization's legal structure. Creates accounts and role mappings only —
 * never a journal entry. Re-running adds accounts that are missing (e.g. a new partner) and changes nothing else.
 */
export async function provisionChart(tx: Tx, actor: Actor, opts: { includeOptional: string[] }) {
  const profile = await getProfile(tx, actor.orgId);
  const structure = profile?.legalStructure ?? null;
  // "Not decided yet" never selects a legal-form template, and never creates (or skips) tax accounts.
  if (!structure) throw new AppError("CONFLICT", "setup_structure_required");
  if (!isDecided(structure)) throw new AppError("CONFLICT", "setup_structure_undecided");
  const gstPolicy = await getLatestPolicy(tx, actor.orgId, "tax.gst.registration");
  if (!gstPolicy) throw new AppError("CONFLICT", "setup_issue_gst");
  const gstStatus = gstPolicy.value.status;
  if (gstStatus === "UNDECIDED") throw new AppError("CONFLICT", "setup_gst_undecided");
  const tpl = CHART_TEMPLATES[structure];
  const book = await ensureBusinessBook(tx, actor.orgId);
  const existing = await tx.account.findMany({ where: { organizationId: actor.orgId, bookId: book.id } });
  const byCode = new Map(existing.map((a) => [a.code, a]));
  const created: string[] = [];

  const ensure = async (a: { code: string; name: string; nameGu: string; group: AccountGroupKey; isGroup?: boolean; parent?: string; system?: boolean; description?: string }) => {
    const found = byCode.get(a.code);
    if (found) return found;
    const parent = a.parent ? byCode.get(a.parent) : undefined;
    const row = await tx.account.create({
      data: {
        organizationId: actor.orgId, bookId: book.id, code: a.code, name: a.name, nameGu: a.nameGu, accountClass: groupClass(a.group),
        groupKey: a.group, isGroup: !!a.isGroup, isSystem: !!a.system, parentId: parent?.id ?? null, description: a.description ?? null,
      },
    });
    byCode.set(a.code, row);
    created.push(a.code);
    return row;
  };
  const mapRole = (role: string, accountId: string) =>
    tx.accountRoleMap.upsert({
      where: { organizationId_bookId_role: { organizationId: actor.orgId, bookId: book.id, role } },
      create: { organizationId: actor.orgId, bookId: book.id, role, accountId }, update: {},
    });

  for (const a of applicableAccounts(tpl, { gst: gstStatus, includeOptional: new Set(opts.includeOptional) })) {
    const row = await ensure(a);
    if (a.role) await mapRole(a.role, row.id);
  }
  // Per-person accounts only for confirmed stakeholders whose role carries them (drafts get nothing).
  const owners = (await listOwners(tx, actor.orgId)).filter((o) => o.isActive && o.recordStatus === "CONFIRMED" && ACCOUNT_ROLES[structure].includes(o.role));
  for (const [i, o] of owners.entries()) {
    for (const p of tpl.ownerAccounts) {
      if (p.optional && !opts.includeOptional.includes(`owner:${p.kind}`)) continue;
      const roleKey = ownerRole(p.kind, o.id);
      const mapped = await tx.accountRoleMap.findUnique({ where: { organizationId_bookId_role: { organizationId: actor.orgId, bookId: book.id, role: roleKey } } });
      if (mapped) continue;
      let n = i + 1;
      let code = `${p.codePrefix}${String(n).padStart(2, "0")}`;
      while (byCode.has(code)) code = `${p.codePrefix}${String(++n).padStart(2, "0")}`;
      const row = await ensure({ code, name: p.name.replace("{owner}", o.name), nameGu: p.nameGu.replace("{owner}", o.nameGu ?? o.name), group: p.group, parent: p.parent, system: true });
      await mapRole(roleKey, row.id);
    }
  }
  const today = istDateString(new Date());
  const prior = await tx.policySetting.findFirst({ where: { organizationId: actor.orgId, key: "coa.provisioned" } });
  if (!prior) {
    await writePolicy(tx, actor, "coa.provisioned", { templateKey: tpl.key, templateVersion: tpl.version, status: tpl.status }, today, "chart provisioned from draft template");
  }
  await recordAudit(tx, { ...auditBase(actor), action: "coa.provision", entity: "account", entityId: null, after: { template: `${tpl.key}@${tpl.version}`, created } });
  return { template: tpl.key, version: tpl.version, created };
}

export async function listAccounts(tx: Tx, orgId: string) {
  return tx.account.findMany({ where: { organizationId: orgId, book: { kind: "BUSINESS" } }, orderBy: { code: "asc" } });
}

export type AccountInput = {
  id?: string;
  code: string;
  name: string;
  nameGu: string | null;
  groupKey: string;
  parentId: string | null;
  description: string | null;
  isGroup: boolean;
};

export async function saveAccount(tx: Tx, actor: Actor, input: AccountInput) {
  if (!isGroupKey(input.groupKey)) throw new AppError("VALIDATION", "coa_group_unknown");
  const cls = ACCOUNT_GROUPS[input.groupKey].cls;
  const book = await ensureBusinessBook(tx, actor.orgId);
  if (input.parentId) {
    const parent = await tx.account.findFirst({ where: { id: input.parentId, organizationId: actor.orgId } });
    if (!parent || !parent.isGroup || parent.accountClass !== cls) throw new AppError("VALIDATION", "coa_parent_invalid");
  }
  const dup = await tx.account.findFirst({ where: { organizationId: actor.orgId, bookId: book.id, code: input.code, ...(input.id ? { NOT: { id: input.id } } : {}) } });
  if (dup) throw new AppError("VALIDATION", "coa_code_taken", { code: ["coa_code_taken"] });
  const data = { code: input.code, name: input.name, nameGu: input.nameGu, groupKey: input.groupKey, accountClass: cls, parentId: input.parentId, description: input.description, isGroup: input.isGroup };
  if (input.id) {
    const before = await tx.account.findFirst({ where: { id: input.id, organizationId: actor.orgId } });
    if (!before) throw new AppError("NOT_FOUND");
    if (before.accountClass !== cls || before.isGroup !== input.isGroup) {
      const used = await tx.journalLine.count({ where: { accountId: before.id } });
      if (used || before.isSystem) throw new AppError("CONFLICT", "coa_type_locked");
    }
    if (before.isSystem && before.code !== input.code) throw new AppError("CONFLICT", "coa_system_code");
    const row = await tx.account.update({ where: { id: before.id }, data });
    await recordAudit(tx, { ...auditBase(actor), action: "coa.account.update", entity: "account", entityId: row.id, before, after: row });
    return row;
  }
  const row = await tx.account.create({ data: { organizationId: actor.orgId, bookId: book.id, ...data } });
  await recordAudit(tx, { ...auditBase(actor), action: "coa.account.create", entity: "account", entityId: row.id, after: row });
  return row;
}

export async function setAccountStatus(tx: Tx, actor: Actor, id: string, status: "ACTIVE" | "INACTIVE") {
  const before = await tx.account.findFirst({ where: { id, organizationId: actor.orgId } });
  if (!before) throw new AppError("NOT_FOUND");
  if (status === "INACTIVE") {
    const mapped = await tx.accountRoleMap.count({ where: { accountId: id } });
    if (mapped) throw new AppError("CONFLICT", "coa_role_mapped");
  }
  const row = await tx.account.update({ where: { id }, data: { status } });
  await recordAudit(tx, { ...auditBase(actor), action: `coa.account.${status === "ACTIVE" ? "activate" : "deactivate"}`, entity: "account", entityId: id, before: { status: before.status }, after: { status } });
  return row;
}

export async function resolveRole(tx: Tx, orgId: string, role: string) {
  const book = await ensureBusinessBook(tx, orgId);
  const m = await tx.accountRoleMap.findUnique({ where: { organizationId_bookId_role: { organizationId: orgId, bookId: book.id, role } } });
  if (!m) throw new AppError("CONFLICT", "coa_role_missing");
  return m.accountId;
}

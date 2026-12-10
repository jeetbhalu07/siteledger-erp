import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import type { Tx } from "@/server/db";
import { recordAudit } from "@/server/audit/service";
import { AppError } from "@/server/authz/errors";
import { decryptString, encryptString } from "@/server/security/crypto";
import type { Actor } from "@/modules/ledger/service";
import { auditBase } from "@/modules/setup/service";
import { maskAccount, maskPan, partyNameKey, type PartyData } from "./schemas";

const panContext = (id: string) => `party:${id}:pan`;
const bankContext = (id: string) => `party:${id}:bank`;

type Bank = { bankName: string | null; accountNo: string; ifsc: string | null };

/** Encrypted PAN and bank columns for a party (plain values never reach the database or the audit log). */
function sensitive(id: string, d: Pick<PartyData, "pan" | "bankName" | "bankAccountNo" | "bankIfsc">) {
  const bank: Bank | null = d.bankAccountNo ? { bankName: d.bankName, accountNo: d.bankAccountNo, ifsc: d.bankIfsc } : null;
  return {
    panEnc: d.pan ? encryptString(d.pan, panContext(id)) : null,
    panMasked: d.pan ? maskPan(d.pan) : null,
    bankEnc: bank ? encryptString(JSON.stringify(bank), bankContext(id)) : null,
    bankMasked: bank ? `${bank.bankName ? `${bank.bankName} ` : ""}${maskAccount(bank.accountNo)}` : null,
  };
}

/** Decrypts PAN and bank details. Callers must hold party.manage. */
export function revealParty(p: { id: string; panEnc: string | null; bankEnc: string | null }) {
  const bank = p.bankEnc ? (JSON.parse(decryptString(p.bankEnc, bankContext(p.id))) as Bank) : null;
  return { pan: p.panEnc ? decryptString(p.panEnc, panContext(p.id)) : null, bankName: bank?.bankName ?? null, bankAccountNo: bank?.accountNo ?? null, bankIfsc: bank?.ifsc ?? null };
}

/** Likely duplicates: same normalized name, same phone or same GSTIN (active or not). */
export async function findPartyDuplicates(tx: Tx, orgId: string, d: Pick<PartyData, "name" | "phone" | "gstin">, excludeId?: string) {
  const or: Prisma.PartyWhereInput[] = [{ nameKey: partyNameKey(d.name) }];
  if (d.phone) or.push({ phone: d.phone }, { altPhone: d.phone });
  if (d.gstin) or.push({ gstin: d.gstin });
  return tx.party.findMany({
    where: { organizationId: orgId, OR: or, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { id: true, code: true, name: true, nameGu: true, phone: true, isActive: true }, take: 5, orderBy: { code: "asc" },
  });
}

async function assertGstinFree(tx: Tx, orgId: string, gstin: string | null, excludeId?: string) {
  if (!gstin) return;
  const n = await tx.party.count({ where: { organizationId: orgId, gstin, ...(excludeId ? { id: { not: excludeId } } : {}) } });
  if (n) throw new AppError("CONFLICT", "party_gstin_taken", { gstin: ["party_gstin_taken"] });
}

async function nextPartyCode(tx: Tx, orgId: string) {
  // Serialises code allocation per organization inside this transaction.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`party-code:${orgId}`}, 0))`;
  const n = await tx.party.count({ where: { organizationId: orgId } });
  for (let i = n + 1; ; i++) {
    const code = `P-${String(i).padStart(4, "0")}`;
    if (!(await tx.party.count({ where: { organizationId: orgId, code } }))) return code;
  }
}

const plain = (d: PartyData) => ({
  name: d.name, nameGu: d.nameGu, nameKey: partyNameKey(d.name), kinds: d.kinds, contactPerson: d.contactPerson, phone: d.phone, altPhone: d.altPhone,
  email: d.email, addressLine: d.addressLine, city: d.city, state: d.state, pincode: d.pincode, gstin: d.gstin, notes: d.notes,
});

const auditView = (d: PartyData) => ({ name: d.name, kinds: d.kinds, phone: d.phone, gstin: d.gstin, hasPan: !!d.pan, hasBank: !!d.bankAccountNo });

export type SavePartyResult = { status: "SAVED"; id: string; code: string } | { status: "POSSIBLE_DUPLICATE"; matches: Awaited<ReturnType<typeof findPartyDuplicates>> };

/** Creates a party. Likely duplicates are returned (nothing saved) unless the user confirmed after seeing them. */
export async function createParty(tx: Tx, actor: Actor, d: PartyData): Promise<SavePartyResult> {
  await assertGstinFree(tx, actor.orgId, d.gstin);
  if (!d.confirmDuplicate) {
    const matches = await findPartyDuplicates(tx, actor.orgId, d);
    if (matches.length) return { status: "POSSIBLE_DUPLICATE", matches };
  }
  const id = randomUUID();
  const code = await nextPartyCode(tx, actor.orgId);
  await tx.party.create({ data: { id, organizationId: actor.orgId, code, createdById: actor.userId, ...plain(d), ...sensitive(id, d) } });
  await recordAudit(tx, { ...auditBase(actor), action: "party.create", entity: "party", entityId: id, after: { code, ...auditView(d), duplicateConfirmed: d.confirmDuplicate } });
  return { status: "SAVED", id, code };
}

export async function updateParty(tx: Tx, actor: Actor, input: { id: string; version: number; data: PartyData }): Promise<SavePartyResult> {
  const p = await tx.party.findFirst({ where: { id: input.id, organizationId: actor.orgId } });
  if (!p) throw new AppError("NOT_FOUND");
  if (p.version !== input.version) throw new AppError("CONFLICT", "record_changed");
  const d = input.data;
  await assertGstinFree(tx, actor.orgId, d.gstin, p.id);
  if (!d.confirmDuplicate && partyNameKey(d.name) !== p.nameKey) {
    const matches = await findPartyDuplicates(tx, actor.orgId, d, p.id);
    if (matches.length) return { status: "POSSIBLE_DUPLICATE", matches };
  }
  await tx.party.update({ where: { id: p.id }, data: { ...plain(d), ...sensitive(p.id, d), version: { increment: 1 } } });
  const before = revealParty(p);
  await recordAudit(tx, {
    ...auditBase(actor), action: "party.update", entity: "party", entityId: p.id,
    before: { name: p.name, kinds: p.kinds, phone: p.phone, gstin: p.gstin },
    after: { ...auditView(d), panChanged: before.pan !== d.pan, bankChanged: before.bankAccountNo !== d.bankAccountNo || before.bankIfsc !== d.bankIfsc },
  });
  return { status: "SAVED", id: p.id, code: p.code };
}

/** Parties are never deleted; inactive parties keep every reference and simply stop appearing in pickers. */
export async function setPartyActive(tx: Tx, actor: Actor, id: string, active: boolean) {
  const p = await tx.party.findFirst({ where: { id, organizationId: actor.orgId } });
  if (!p) throw new AppError("NOT_FOUND");
  if (p.isActive === active) return;
  await tx.party.update({ where: { id }, data: { isActive: active, version: { increment: 1 } } });
  await recordAudit(tx, { ...auditBase(actor), action: active ? "party.activate" : "party.deactivate", entity: "party", entityId: id });
}

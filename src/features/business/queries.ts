import "server-only";
import { withTenantTx } from "@/server/db";
import type { RequestContext } from "@/server/auth/session";
import { getLatestPolicy, getProfile, getSetupStatus, isDecided, listOwners, ownerRolesFor } from "@/modules/setup/service";
import { listMoneyAccounts } from "@/modules/cashbank/service";
import { listSources } from "@/modules/imports/service";
import { fiscalYearContaining } from "@/modules/ledger/fiscal";
import { istDateString } from "@/lib/dates";

const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");
const dec = (v: { toString(): string } | null | undefined) => (v == null ? "" : v.toString());

/** Everything the setup wizard shows. Read-only; values are serialisable (money as strings). */
export async function getBusinessSetup(ctx: RequestContext) {
  return withTenantTx({ orgId: ctx.auth.orgId, userId: ctx.auth.userId }, async (tx) => {
    const orgId = ctx.auth.orgId;
    const [status, profile, owners, gst, fyMonth, years, money, coa, approval, migration, sources, accountCount, members] = await Promise.all([
      getSetupStatus(tx, orgId), getProfile(tx, orgId), listOwners(tx, orgId), getLatestPolicy(tx, orgId, "tax.gst.registration"),
      getLatestPolicy(tx, orgId, "fy.startMonth"),
      tx.fiscalYear.findMany({ where: { organizationId: orgId }, orderBy: { startDate: "asc" }, select: { id: true, label: true, startDate: true, endDate: true, status: true } }),
      listMoneyAccounts(tx, orgId), tx.policySetting.findFirst({ where: { organizationId: orgId, key: "coa.provisioned" } }),
      getLatestPolicy(tx, orgId, "coa.templateApproval"), getLatestPolicy(tx, orgId, "migration.strategy"), listSources(tx, orgId),
      tx.account.count({ where: { organizationId: orgId } }),
      tx.membership.findMany({ where: { organizationId: orgId, isActive: true }, select: { userId: true, user: { select: { name: true } } }, orderBy: { createdAt: "asc" } }),
    ]);
    const todayYmd = istDateString(new Date());
    return {
      status,
      profile: {
        legalName: profile?.legalName ?? "", tradeName: profile?.tradeName ?? "", pan: profile?.pan ?? "", registrationNo: profile?.registrationNo ?? "",
        addressLine1: profile?.addressLine1 ?? "", addressLine2: profile?.addressLine2 ?? "", city: profile?.city ?? "", district: profile?.district ?? "",
        state: profile?.state ?? "", pincode: profile?.pincode ?? "", phone: profile?.phone ?? "", email: profile?.email ?? "",
      },
      legalStructure: profile?.legalStructure ?? null,
      structureLocked: status.activated || accountCount > 0,
      roles: ownerRolesFor(profile?.legalStructure ?? null),
      structureDecided: isDecided(profile?.legalStructure),
      owners: owners.map((o) => ({
        id: o.id, name: o.name, nameGu: o.nameGu ?? "", role: o.role, recordStatus: o.recordStatus, isActive: o.isActive,
        phone: o.phone ?? "", email: o.email ?? "", address: o.address ?? "", effectiveFrom: ymd(o.effectiveFrom), effectiveTo: ymd(o.effectiveTo),
        ownershipPct: dec(o.ownershipPct), profitSharePct: dec(o.profitSharePct), lossSharePct: dec(o.lossSharePct), agreedCapital: dec(o.agreedCapital),
        managementAuthority: o.managementAuthority, financialAuthority: o.financialAuthority, linkedUserId: o.linkedUserId ?? "", notes: o.notes ?? "",
      })),
      members: members.map((m) => ({ userId: m.userId, name: m.user.name })),
      gst: gst ? { ...(gst.value as { status: string; gstin?: string }), effectiveFrom: String(gst.effectiveFrom) } : null,
      fyMonth: fyMonth?.value ?? null,
      suggestedStartYear: fyMonth ? Number(fiscalYearContaining(todayYmd, fyMonth.value).start.slice(0, 4)) : null,
      years: years.map((y) => ({ id: y.id, label: y.label, start: ymd(y.startDate), end: ymd(y.endDate), status: y.status })),
      money: money.map((a) => ({ id: a.id, code: a.code, name: a.name, nameGu: a.nameGu ?? "", groupKey: a.groupKey, bankName: a.bank?.bankName ?? "", last4: a.bank?.accountLast4 ?? "" })),
      chart: coa ? { ...(coa.value as { templateKey: string; templateVersion: string; status: string }), accounts: accountCount } : null,
      approval: approval ? { approvedByName: approval.value.approvedByName, approvedOn: approval.value.approvedOn } : null,
      migration: migration ? { strategy: migration.value.strategy, cutoverDate: migration.value.cutoverDate } : null,
      sources: sources.map((s) => ({ id: s.id, kind: s.kind, name: s.name, description: s.description ?? "", coversFrom: ymd(s.coversFrom), coversTo: ymd(s.coversTo), custodian: s.custodian ?? "", batches: s._count.batches })),
      today: todayYmd,
    };
  });
}

export type BusinessSetupData = Awaited<ReturnType<typeof getBusinessSetup>>;

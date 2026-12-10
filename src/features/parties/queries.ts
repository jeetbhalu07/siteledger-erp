import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { withTenantTx } from "@/server/db";
import type { RequestContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/authz/errors";
import { PARTY_KINDS_PHASE2 } from "@/modules/parties/schemas";
import { revealParty } from "@/modules/parties/service";

export const PARTY_PAGE_SIZE = 25;

export type PartyFilters = { q: string; kind: string; status: "active" | "inactive" | "all"; page: number };

export function partyFilters(sp: Record<string, string | string[] | undefined>): PartyFilters {
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const status = one("status");
  const page = Number.parseInt(one("page"), 10);
  return {
    q: one("q").trim().slice(0, 100),
    kind: (PARTY_KINDS_PHASE2 as readonly string[]).includes(one("kind")) ? one("kind") : "",
    status: status === "inactive" || status === "all" ? status : "active",
    page: Number.isFinite(page) && page > 0 ? page : 1,
  };
}

/** Party list. Masked PAN/bank only; full values are shown only on the edit form to party.manage. */
export async function listParties(ctx: RequestContext, f: PartyFilters) {
  return withTenantTx({ orgId: ctx.auth.orgId, userId: ctx.auth.userId }, async (tx) => {
    const where: Prisma.PartyWhereInput = {
      organizationId: ctx.auth.orgId,
      ...(f.status === "all" ? {} : { isActive: f.status === "active" }),
      ...(f.kind ? { kinds: { has: f.kind as never } } : {}),
      ...(f.q ? { OR: [
        { name: { contains: f.q, mode: "insensitive" } }, { nameGu: { contains: f.q, mode: "insensitive" } },
        { code: { contains: f.q, mode: "insensitive" } }, { phone: { contains: f.q } }, { gstin: { contains: f.q.toUpperCase() } },
        { city: { contains: f.q, mode: "insensitive" } },
      ] } : {}),
    };
    const [rows, total] = await Promise.all([
      tx.party.findMany({
        where, orderBy: [{ isActive: "desc" }, { name: "asc" }], skip: (f.page - 1) * PARTY_PAGE_SIZE, take: PARTY_PAGE_SIZE,
        select: { id: true, code: true, name: true, nameGu: true, kinds: true, phone: true, city: true, gstin: true, isActive: true, _count: { select: { clientSites: true } } },
      }),
      tx.party.count({ where }),
    ]);
    return {
      rows: rows.map((p) => ({ id: p.id, code: p.code, name: p.name, nameGu: p.nameGu, kinds: p.kinds as string[], phone: p.phone, city: p.city, gstin: p.gstin, isActive: p.isActive, sites: p._count.clientSites })),
      total, pages: Math.max(1, Math.ceil(total / PARTY_PAGE_SIZE)),
    };
  });
}

/** One party for its page. Decrypted PAN/bank details only for party.manage. */
export async function getParty(ctx: RequestContext, id: string) {
  return withTenantTx({ orgId: ctx.auth.orgId, userId: ctx.auth.userId }, async (tx) => {
    const p = await tx.party.findFirst({
      where: { id, organizationId: ctx.auth.orgId },
      include: { clientSites: { select: { id: true, code: true, name: true, nameGu: true, status: true }, orderBy: { code: "asc" } } },
    });
    if (!p) throw new AppError("NOT_FOUND");
    const manage = can(ctx.auth, "party.manage");
    const secret = manage ? revealParty(p) : { pan: null, bankName: null, bankAccountNo: null, bankIfsc: null };
    // Sites the viewer cannot open are counted but not named.
    const visible = p.clientSites.filter((s) => ctx.auth.allSites || ctx.auth.siteIds.includes(s.id));
    return {
      id: p.id, code: p.code, version: p.version, isActive: p.isActive, kinds: p.kinds as string[],
      form: {
        name: p.name, nameGu: p.nameGu ?? "", kinds: (p.kinds as string[]).filter((k) => (PARTY_KINDS_PHASE2 as readonly string[]).includes(k)) as (typeof PARTY_KINDS_PHASE2)[number][],
        contactPerson: p.contactPerson ?? "", phone: p.phone ?? "", altPhone: p.altPhone ?? "", email: p.email ?? "", addressLine: p.addressLine ?? "",
        city: p.city ?? "", state: p.state ?? "", pincode: p.pincode ?? "", gstin: p.gstin ?? "", pan: secret.pan ?? "", bankName: secret.bankName ?? "",
        bankAccountNo: secret.bankAccountNo ?? "", bankIfsc: secret.bankIfsc ?? "", notes: p.notes ?? "", confirmDuplicate: false,
      },
      panMasked: p.panMasked, bankMasked: p.bankMasked,
      sites: visible.map((s) => ({ id: s.id, code: s.code, name: s.name, nameGu: s.nameGu, status: s.status as string })),
      hiddenSites: p.clientSites.length - visible.length,
    };
  });
}

/** Active parties for pickers (optionally only one kind). */
export async function partyOptions(ctx: RequestContext, kind?: (typeof PARTY_KINDS_PHASE2)[number]) {
  return withTenantTx({ orgId: ctx.auth.orgId, userId: ctx.auth.userId }, (tx) =>
    tx.party.findMany({
      where: { organizationId: ctx.auth.orgId, isActive: true, ...(kind ? { kinds: { has: kind } } : {}) },
      orderBy: { name: "asc" }, take: 1000, select: { id: true, code: true, name: true, nameGu: true },
    }));
}

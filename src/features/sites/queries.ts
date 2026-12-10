import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { withTenantTx } from "@/server/db";
import type { RequestContext } from "@/server/auth/session";
import { can, canAccessSite, siteScopeWhere } from "@/server/authz/authorize";
import { AppError } from "@/server/authz/errors";
import { moneyString } from "@/lib/money";
import { allowedNextStatuses, type SiteStatusKey } from "@/modules/sites/lifecycle";

export const SITE_PAGE_SIZE = 25;
const STATUSES = ["UPCOMING", "ACTIVE", "ON_HOLD", "COMPLETED"] as const;
const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");

export type SiteFilters = { q: string; status: string; page: number };

export function siteFilters(sp: Record<string, string | string[] | undefined>): SiteFilters {
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const page = Number.parseInt(one("page"), 10);
  const status = one("status");
  return {
    q: one("q").trim().slice(0, 100),
    status: (STATUSES as readonly string[]).includes(status) || status === "all" ? status : "",
    page: Number.isFinite(page) && page > 0 ? page : 1,
  };
}

/** Sites the user may see (all sites, or only assigned ones). Default view hides completed sites. */
export async function listSites(ctx: RequestContext, f: SiteFilters) {
  return withTenantTx({ orgId: ctx.auth.orgId, userId: ctx.auth.userId }, async (tx) => {
    const where: Prisma.SiteWhereInput = {
      organizationId: ctx.auth.orgId,
      ...siteScopeWhere(ctx.auth, "id"),
      ...(f.status === "all" ? {} : f.status ? { status: f.status as SiteStatusKey } : { status: { in: ["UPCOMING", "ACTIVE", "ON_HOLD"] } }),
      ...(f.q ? { OR: [
        { name: { contains: f.q, mode: "insensitive" } }, { nameGu: { contains: f.q, mode: "insensitive" } }, { code: { contains: f.q, mode: "insensitive" } },
        { city: { contains: f.q, mode: "insensitive" } }, { client: { is: { name: { contains: f.q, mode: "insensitive" } } } },
      ] } : {}),
    };
    const [rows, total] = await Promise.all([
      tx.site.findMany({
        where, orderBy: [{ status: "asc" }, { code: "asc" }], skip: (f.page - 1) * SITE_PAGE_SIZE, take: SITE_PAGE_SIZE,
        select: {
          id: true, code: true, name: true, nameGu: true, status: true, city: true, progressPct: true, expectedEndDate: true,
          client: { select: { name: true, nameGu: true } }, supervisor: { select: { user: { select: { name: true } } } },
        },
      }),
      tx.site.count({ where }),
    ]);
    return {
      rows: rows.map((s) => ({
        id: s.id, code: s.code, name: s.name, nameGu: s.nameGu, status: s.status as string, city: s.city, progressPct: s.progressPct.toString(),
        expectedEndDate: ymd(s.expectedEndDate), client: s.client, supervisor: s.supervisor?.user.name ?? null,
      })),
      total, pages: Math.max(1, Math.ceil(total / SITE_PAGE_SIZE)),
    };
  });
}

/** Full site page. NOT_FOUND for a site outside the caller's access (ids are not confirmed). */
export async function getSite(ctx: RequestContext, id: string) {
  if (!canAccessSite(ctx.auth, id)) throw new AppError("NOT_FOUND");
  return withTenantTx({ orgId: ctx.auth.orgId, userId: ctx.auth.userId }, async (tx) => {
    const s = await tx.site.findFirst({
      where: { id, organizationId: ctx.auth.orgId },
      include: {
        client: { select: { id: true, code: true, name: true, nameGu: true, phone: true } },
        supervisor: { select: { id: true, user: { select: { name: true } } } },
        members: { select: { membership: { select: { id: true, isActive: true, allSites: true, user: { select: { name: true } } } } } },
        milestones: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
        progress: { orderBy: [{ asOf: "desc" }, { createdAt: "desc" }], take: 30 },
        changeOrders: { orderBy: { createdAt: "asc" } },
        statusChanges: { orderBy: { changedAt: "desc" }, take: 50 },
      },
    });
    if (!s) throw new AppError("NOT_FOUND");
    const userIds = [...new Set([...s.progress.map((p) => p.recordedById), ...s.statusChanges.map((c) => c.changedById)])];
    const [users, files] = await Promise.all([
      tx.membership.findMany({ where: { organizationId: ctx.auth.orgId, userId: { in: userIds } }, select: { userId: true, user: { select: { name: true } } } }),
      tx.attachment.findMany({
        where: { organizationId: ctx.auth.orgId, ownerType: "site", ownerId: s.id, deletedAt: null }, orderBy: { createdAt: "desc" }, take: 100,
        select: { id: true, purpose: true, fileName: true, mime: true, size: true, createdAt: true },
      }),
    ]);
    const nameOf = new Map(users.map((u) => [u.userId, u.user.name]));
    // Contract value and change-order amounts are commercial information: only for people who manage sites or see money reports.
    const commercial = can(ctx.auth, "site.manage") || can(ctx.auth, "reports.finance.read");
    return {
      commercial,
      id: s.id, version: s.version, code: s.code, name: s.name, nameGu: s.nameGu, status: s.status as SiteStatusKey,
      nextStatuses: allowedNextStatuses(s.status as SiteStatusKey).filter((x) => x !== "CLOSED"),
      projectType: s.projectType as string | null, contractType: s.contractType as string | null,
      contractAmount: commercial && s.contractAmount ? moneyString(s.contractAmount) : null, retentionPct: commercial ? s.retentionPct?.toString() ?? null : null,
      contractDate: ymd(s.contractDate), startDate: ymd(s.startDate), expectedEndDate: ymd(s.expectedEndDate), actualEndDate: ymd(s.actualEndDate),
      address: [s.addressLine, s.city, s.district, s.state, s.pincode].filter(Boolean).join(", "),
      latitude: s.latitude?.toString() ?? null, longitude: s.longitude?.toString() ?? null,
      contactName: s.contactName, contactPhone: s.contactPhone, notes: s.notes, progressPct: s.progressPct.toString(),
      client: s.client, supervisor: s.supervisor ? { id: s.supervisor.id, name: s.supervisor.user.name } : null,
      staff: s.members.filter((m) => m.membership.isActive).map((m) => ({ id: m.membership.id, name: m.membership.user.name })),
      milestones: s.milestones.map((m) => ({ id: m.id, title: m.title, titleGu: m.titleGu, plannedDate: ymd(m.plannedDate), doneDate: ymd(m.doneDate), status: m.status as string, notes: m.notes })),
      progress: s.progress.map((p) => ({ id: p.id, asOf: ymd(p.asOf), progressPct: p.progressPct.toString(), note: p.note, by: nameOf.get(p.recordedById) ?? "—" })),
      changeOrders: commercial ? s.changeOrders.map((c) => ({ id: c.id, number: c.number, description: c.description, amount: moneyString(c.amount), status: c.status as string, decidedOn: ymd(c.decidedOn) })) : [],
      history: s.statusChanges.map((c) => ({ id: c.id, from: c.fromStatus as string | null, to: c.toStatus as string, reason: c.reason, at: c.changedAt.toISOString(), by: nameOf.get(c.changedById) ?? "—" })),
      files: files.map((f) => ({ id: f.id, kind: f.purpose === "site-photo" ? "PHOTO" : "DOCUMENT", fileName: f.fileName, mime: f.mime, size: f.size, at: f.createdAt.toISOString() })),
      form: {
        code: s.code, name: s.name, nameGu: s.nameGu ?? "", clientPartyId: s.clientPartyId ?? "", projectType: (s.projectType ?? "") as never, contractType: (s.contractType ?? "") as never,
        contractAmount: s.contractAmount ? moneyString(s.contractAmount) : "", contractDate: ymd(s.contractDate), startDate: ymd(s.startDate), expectedEndDate: ymd(s.expectedEndDate),
        retentionPct: s.retentionPct?.toString() ?? "", addressLine: s.addressLine ?? "", city: s.city ?? "", district: s.district ?? "", state: s.state ?? "", pincode: s.pincode ?? "",
        latitude: s.latitude?.toString() ?? "", longitude: s.longitude?.toString() ?? "", contactName: s.contactName ?? "", contactPhone: s.contactPhone ?? "",
        supervisorMembershipId: s.supervisorMembershipId ?? "", notes: s.notes ?? "",
      },
    };
  });
}

export type SiteDetail = Awaited<ReturnType<typeof getSite>>;

/** Choices for the site form: client parties and active members who could supervise. */
export async function siteFormOptions(ctx: RequestContext) {
  return withTenantTx({ orgId: ctx.auth.orgId, userId: ctx.auth.userId }, async (tx) => {
    const [clients, members] = await Promise.all([
      tx.party.findMany({ where: { organizationId: ctx.auth.orgId, isActive: true, kinds: { has: "CLIENT" } }, orderBy: { name: "asc" }, take: 1000, select: { id: true, code: true, name: true, nameGu: true } }),
      tx.membership.findMany({
        where: { organizationId: ctx.auth.orgId, isActive: true }, orderBy: { createdAt: "asc" },
        select: { id: true, user: { select: { name: true } }, roles: { select: { role: { select: { key: true } } } } },
      }),
    ]);
    return {
      clients,
      supervisors: members.map((m) => ({ id: m.id, name: m.user.name, isSupervisor: m.roles.some((r) => r.role.key === "site_supervisor") }))
        .sort((a, b) => Number(b.isSupervisor) - Number(a.isSupervisor) || a.name.localeCompare(b.name)),
    };
  });
}

/** Suggested next site code (S-001, S-002…). People may type their own. */
export async function suggestSiteCode(ctx: RequestContext) {
  return withTenantTx({ orgId: ctx.auth.orgId, userId: ctx.auth.userId }, async (tx) => {
    const n = await tx.site.count({ where: { organizationId: ctx.auth.orgId } });
    for (let i = n + 1; ; i++) {
      const code = `S-${String(i).padStart(3, "0")}`;
      if (!(await tx.site.count({ where: { organizationId: ctx.auth.orgId, code } }))) return code;
    }
  });
}

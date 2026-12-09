import { createTranslator } from "next-intl";
import { getRequestContext, type RequestContext } from "@/server/auth/session";
import { AppError } from "@/server/authz/errors";
import { can, type AuthContext } from "@/server/authz/authorize";
import type { Permission } from "@/server/authz/permissions";
import { withTenantTx } from "@/server/db";
import { recordAudit } from "@/server/audit/service";
import { hitRateLimit } from "@/server/security/rate-limit";
import { requestInfoFrom } from "@/server/security/request-info";
import { logger } from "@/server/logger";
import { isLocale } from "@/i18n/routing";
import { toCsv } from "@/lib/csv";
import { accountDetail, defaultFrom, reportQueries, today, ymdParam } from "@/features/accounting/queries";
import { IMPORT_FIELDS, templateCsv, type ImportKindKey } from "@/modules/imports/spec";

/**
 * CSV exports of Phase 1 reports. Each export: signed-in user → permission (advanced reports also need the advanced
 * view permission) → tenant transaction → figures from the metric registry → audit entry → CSV with formula guard.
 */

type Rows = (string | number | null)[][];
/** Root translator (keys like "acct.debit"); the typed overloads do not accept namespaced keys without a namespace. */
type T = ((key: string, values?: Record<string, string | number>) => string) & { has: (key: string) => boolean };
type Spec = { permissions: Permission[]; build: (ctx: RequestContext, q: URLSearchParams, t: T) => Promise<Rows> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const range = (q: URLSearchParams) => {
  const to = ymdParam(q.get("to") ?? undefined, today());
  return { from: ymdParam(q.get("from") ?? undefined, defaultFrom(to)), to };
};

const SPECS: Record<string, Spec> = {
  "trial-balance": {
    permissions: ["reports.finance.read", "ui.advanced"],
    build: async (ctx, q, t) => {
      const tb = await reportQueries.trialBalance(ctx, ymdParam(q.get("asOf") ?? undefined, today()));
      return [[t("acct.code"), t("acct.account"), t("acct.debit"), t("acct.credit")],
        ...tb.rows.map((r) => [r.code, r.name, r.side === "DR" ? r.balance : "", r.side === "CR" ? r.balance : ""]),
        ["", t("acct.total"), tb.totalDebit, tb.totalCredit]];
    },
  },
  journal: {
    permissions: ["reports.finance.read", "ui.advanced"],
    build: async (ctx, q, t) => {
      const { from, to } = range(q);
      const rows = await reportQueries.journal(ctx, from, to);
      return [[t("acct.date"), t("acct.number"), t("acct.code"), t("acct.account"), t("acct.debit"), t("acct.credit"), t("acct.narration")],
        ...rows.flatMap((e) => e.lines.map((l) => [e.entryDate, e.voucherNumber, l.code, l.name, l.debit, l.credit, e.narration]))];
    },
  },
  "general-ledger": {
    permissions: ["reports.finance.read", "ui.advanced"],
    build: async (ctx, q, t) => {
      const { from, to } = range(q);
      const gl = await reportQueries.generalLedger(ctx, from, to);
      const out: Rows = [[t("acct.code"), t("acct.account"), t("acct.date"), t("acct.number"), t("acct.narration"), t("acct.debit"), t("acct.credit"), t("acct.runningBalance")]];
      for (const a of gl.accounts) {
        out.push([a.account.code, a.account.name, from, "", t("acct.openingRow"), "", "", a.opening]);
        for (const l of a.lines) out.push([a.account.code, a.account.name, l.entryDate, l.voucherNumber, l.narration, l.debit, l.credit, l.running]);
        out.push([a.account.code, a.account.name, to, "", t("acct.closingRow"), a.totalDebit, a.totalCredit, a.closing]);
      }
      return out;
    },
  },
  register: {
    permissions: ["reports.finance.read"],
    build: async (ctx, q, t) => {
      const { from, to } = range(q);
      const rows = await reportQueries.journal(ctx, from, to);
      return [[t("reports.colDate"), t("reports.colNumber"), t("reports.colKind"), t("reports.colNote"), t("reports.colAmount")],
        ...rows.map((e) => [e.entryDate, e.voucherNumber, t.has(`entries.intent_${e.intent}`) ? t(`entries.intent_${e.intent}`) : t("reports.kindReversal"), e.narration, e.total])];
    },
  },
  "cash-book": { permissions: ["reports.finance.read"], build: (ctx, q, t) => moneyBookRows(ctx, "cash", q, t) },
  "bank-book": { permissions: ["reports.finance.read"], build: (ctx, q, t) => moneyBookRows(ctx, "bank", q, t) },
  account: {
    permissions: ["reports.finance.read"],
    build: async (ctx, q, t) => {
      const id = q.get("id") ?? "";
      if (!UUID.test(id)) throw new AppError("NOT_FOUND");
      const d = await accountDetail(ctx, id, range(q));
      if (!d?.statement) throw new AppError("NOT_FOUND");
      // Plain "in / out" for cash and bank; other accounts need the advanced view.
      if (!d.account.isMoney && !can(ctx.auth, "ui.advanced")) throw new AppError("FORBIDDEN");
      const inOut = d.account.isMoney ? [t("reports.colIn"), t("reports.colOut")] : [t("acct.debit"), t("acct.credit")];
      return [[t("reports.colDate"), t("reports.colNumber"), t("reports.colNote"), ...inOut, t("reports.colBalance")],
        ["", "", t("reports.openingBalance"), "", "", d.statement.opening],
        ...d.statement.lines.map((l) => [l.entryDate, l.voucherNumber, l.narration, l.debit, l.credit, l.running]),
        ["", "", t("reports.closingBalance"), d.statement.totalDebit, d.statement.totalCredit, d.statement.closing]];
    },
  },
  periods: {
    permissions: ["reports.finance.read"],
    build: async (ctx, _q, t) => {
      const years = await reportQueries.periods(ctx);
      return [[t("periods.year"), t("periods.month"), t("periods.from"), t("periods.to"), t("periods.status"), t("periods.entries")],
        ...years.flatMap((y) => y.periods.map((p) => [y.label, p.periodNo, p.start, p.end, p.status, p.entries]))];
    },
  },
  "import-template": {
    permissions: ["import.run"],
    build: async (_ctx, q) => {
      const kind = q.get("kind") as ImportKindKey;
      if (!Object.hasOwn(IMPORT_FIELDS, kind)) throw new AppError("NOT_FOUND");
      return templateCsv(kind).trim().split("\r\n").map((l) => l.split(","));
    },
  },
  "import-errors": {
    permissions: ["import.run"],
    build: async (ctx, q, t) => {
      const id = q.get("id") ?? "";
      if (!UUID.test(id)) throw new AppError("NOT_FOUND");
      return withTenantTx({ orgId: ctx.auth.orgId, userId: ctx.auth.userId }, async (tx) => {
        const batch = await tx.importBatch.findFirst({ where: { id, organizationId: ctx.auth.orgId }, select: { id: true } });
        if (!batch) throw new AppError("NOT_FOUND");
        const rows = await tx.importRow.findMany({ where: { batchId: id, organizationId: ctx.auth.orgId, OR: [{ status: { not: "VALID" } }, { warnings: { not: { equals: null } } }] }, orderBy: { rowNo: "asc" } });
        const msg = (k: string) => (t.has(`errors.${k}`) ? t(`errors.${k}`) : k);
        return [[t("imports.colRow"), t("imports.colSourceRef"), t("imports.colStatus"), t("imports.colProblems"), t("imports.colOriginal")],
          ...rows.map((r) => [r.rowNo, r.sourceRef, r.status, [...((r.errors as string[] | null) ?? []), ...((r.warnings as string[] | null) ?? [])].map(msg).join("; "), (r.raw as string[]).join(" | ")])];
      });
    },
  },
};

async function moneyBookRows(ctx: RequestContext, group: "cash" | "bank", q: URLSearchParams, t: T): Promise<Rows> {
  const { from, to } = range(q);
  const books = await reportQueries.moneyBook(ctx, group, from, to);
  const out: Rows = [[t("reports.colAccount"), t("reports.colDate"), t("reports.colNumber"), t("reports.colNote"), t("reports.colIn"), t("reports.colOut"), t("reports.colBalance")]];
  for (const b of books) {
    out.push([b.account.name, from, "", t("reports.openingBalance"), "", "", b.opening]);
    for (const l of b.lines) out.push([b.account.name, l.entryDate, l.voucherNumber, l.narration, l.debit, l.credit, l.running]);
    out.push([b.account.name, to, "", t("reports.closingBalance"), b.totalDebit, b.totalCredit, b.closing]);
  }
  return out;
}

const STATUS: Record<string, number> = { UNAUTHENTICATED: 401, FORBIDDEN: 403, NOT_FOUND: 404, RATE_LIMITED: 429 };

export async function GET(request: Request, { params }: RouteContext<"/api/export/[report]">) {
  const { report } = await params;
  try {
    const spec = Object.hasOwn(SPECS, report) ? SPECS[report]! : null;
    if (!spec) throw new AppError("NOT_FOUND");
    const ctx = await getRequestContext();
    if (!ctx) throw new AppError("UNAUTHENTICATED");
    if (ctx.session.user.mustChangePassword || ctx.mfaSetupRequired) throw new AppError("FORBIDDEN");
    for (const p of spec.permissions) if (!can(ctx.auth as AuthContext, p)) throw new AppError("FORBIDDEN");
    if (!(await hitRateLimit(`export:${ctx.auth.userId}`, 60, 10 * 60)).allowed) throw new AppError("RATE_LIMITED");
    const url = new URL(request.url);
    const localeParam = url.searchParams.get("locale") ?? "en";
    // A plain translator over the message file: route handlers have no page request config to read.
    const locale = isLocale(localeParam) ? localeParam : "en";
    const messages = (await import(`../../../../../messages/${locale}.json`)).default;
    const t = createTranslator({ locale, messages, timeZone: "Asia/Kolkata" }) as unknown as T;
    const rows = await spec.build(ctx, url.searchParams, t);
    const info = requestInfoFrom(request.headers);
    const params_ = Object.fromEntries([...url.searchParams].filter(([k]) => ["from", "to", "asOf", "id", "kind"].includes(k)));
    await withTenantTx({ orgId: ctx.auth.orgId, userId: ctx.auth.userId }, (tx) =>
      recordAudit(tx, { orgId: ctx.auth.orgId, actorUserId: ctx.auth.userId, action: "report.export", entity: "report", entityId: report, after: { params: params_, rows: rows.length - 1 }, ip: info.ip, userAgent: info.userAgent, requestId: info.requestId }));
    const name = `${report}-${params_.from ?? params_.asOf ?? today()}${params_.to ? `-${params_.to}` : ""}.csv`;
    return new Response(toCsv(rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    if (e instanceof AppError) return new Response(null, { status: STATUS[e.code] ?? 400 });
    logger.error({ err: e }, "export failed");
    return new Response(null, { status: 500 });
  }
}

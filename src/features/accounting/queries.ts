import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { withTenantTx, type Tx } from "@/server/db";
import type { RequestContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { istDateString } from "@/lib/dates";
import { moneyString } from "@/lib/money";
import { isMoneyGroup, isOwnerFundingGroup } from "@/modules/coa/groups";
import { getLatestPolicy, getSetupStatus } from "@/modules/setup/service";
import { intentAvailability, payloadFromVoucher } from "@/modules/vouchers/service";
import { approvalHints, approvalNeedsFor } from "@/modules/approvals/service";
import { listEntryDocuments } from "@/modules/attachments/service";
import { INTENTS, isIntentKey } from "@/modules/vouchers/intents";
import { listBatches, listSources } from "@/modules/imports/service";
import { IMPORT_FIELDS } from "@/modules/imports/spec";
import {
  accountStatement, generalLedger, journalRegister, moneyAccountBalances, moneyBook, openingVerification, periodStatus, reconciliationChecks, trialBalance,
} from "@/modules/reports/metrics/ledger";
import { voucherScope } from "./scope";

/**
 * Read models for the Phase 1 accounting screens. All money figures come from the metric registry or are stored
 * amounts of the entries themselves (decimal strings); nothing is calculated in components.
 */

const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");
const tenant = <T,>(ctx: RequestContext, fn: (tx: Tx, orgId: string) => Promise<T>) =>
  withTenantTx({ orgId: ctx.auth.orgId, userId: ctx.auth.userId }, (tx) => fn(tx, ctx.auth.orgId));

export async function userNames(tx: Tx, ids: (string | null | undefined)[]) {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  if (!unique.length) return new Map<string, string>();
  const users = await tx.user.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } });
  return new Map(users.map((u) => [u.id, u.name]));
}

export const today = () => istDateString(new Date());

/** First day of the current financial year (April–March display default) — only used as a filter default. */
export function defaultFrom(todayYmd: string) {
  const [y, m] = todayYmd.split("-").map(Number) as [number, number];
  return `${m >= 4 ? y : y - 1}-04-01`;
}

/** Validates a yyyy-MM-dd query parameter; falls back to the given default. */
export function ymdParam(v: string | string[] | undefined, fallback: string) {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? v : fallback;
}

// ───────────────────────── Entries ─────────────────────────

export const ENTRY_STATUSES = ["DRAFT", "PENDING_APPROVAL", "APPROVED", "POSTED", "REVERSED", "CANCELLED"] as const;
export type EntryFilters = { status?: string; intent?: string; from?: string; to?: string; q?: string; page: number };
export const ENTRY_PAGE_SIZE = 25;

export async function listEntries(ctx: RequestContext, f: EntryFilters) {
  return tenant(ctx, async (tx, orgId) => {
    const where: Prisma.VoucherWhereInput = {
      organizationId: orgId,
      ...voucherScope(ctx.auth),
      ...((ENTRY_STATUSES as readonly string[]).includes(f.status ?? "") ? { status: f.status as (typeof ENTRY_STATUSES)[number] } : {}),
      ...(f.intent && (isIntentKey(f.intent) || f.intent === "OPENING_BALANCE") ? { intent: f.intent } : {}),
      ...(f.from || f.to ? { voucherDate: { ...(f.from ? { gte: new Date(`${f.from}T00:00:00Z`) } : {}), ...(f.to ? { lte: new Date(`${f.to}T00:00:00Z`) } : {}) } } : {}),
    };
    const q = f.q?.trim().slice(0, 80);
    if (q) {
      where.AND = [{ OR: [
        { narration: { contains: q, mode: "insensitive" } }, { counterparty: { contains: q, mode: "insensitive" } },
        { referenceNo: { contains: q, mode: "insensitive" } }, { journalEntry: { voucherNumber: { contains: q, mode: "insensitive" } } },
      ] }];
    }
    const [total, rows, waiting] = await Promise.all([
      tx.voucher.count({ where }),
      tx.voucher.findMany({
        where, orderBy: [{ voucherDate: "desc" }, { createdAt: "desc" }], skip: (f.page - 1) * ENTRY_PAGE_SIZE, take: ENTRY_PAGE_SIZE,
        include: { journalEntry: { select: { voucherNumber: true } }, lines: { orderBy: { lineNo: "asc" }, select: { debit: true, credit: true, account: { select: { name: true, nameGu: true, groupKey: true } } } } },
      }),
      tx.voucher.count({ where: { organizationId: orgId, status: "PENDING_APPROVAL", ...voucherScope(ctx.auth) } }),
    ]);
    const names = await userNames(tx, rows.map((r) => r.createdById));
    return {
      total, pages: Math.max(1, Math.ceil(total / ENTRY_PAGE_SIZE)), waiting,
      rows: rows.map((r) => {
        // "Main" account in plain words: the non-money side for money in/out, the destination for a transfer.
        const other = r.lines.find((l) => !isMoneyGroup(l.account.groupKey)) ?? r.lines.find((l) => moneyString(l.debit) !== "0.00");
        return {
          id: r.id, intent: r.intent, status: r.status, date: ymd(r.voucherDate), amount: moneyString(r.totalAmount), number: r.journalEntry?.voucherNumber ?? null,
          narration: r.narration, counterparty: r.counterparty, referenceNo: r.referenceNo, createdBy: names.get(r.createdById) ?? "",
          account: other ? { name: other.account.name, nameGu: other.account.nameGu } : null,
        };
      }),
    };
  });
}

export async function getEntry(ctx: RequestContext, id: string) {
  return tenant(ctx, async (tx, orgId) => {
    const v = await tx.voucher.findFirst({
      where: { id, organizationId: orgId, ...voucherScope(ctx.auth) },
      include: {
        lines: { orderBy: { lineNo: "asc" }, include: { account: { select: { id: true, code: true, name: true, nameGu: true, groupKey: true, accountClass: true } } } },
        journalEntry: { select: { id: true, voucherNumber: true, postedAt: true } }, reversalEntry: { select: { id: true, voucherNumber: true, entryDate: true } },
      },
    });
    if (!v) return null;
    const siteIds = v.lines.map((l) => l.siteId).filter((s): s is string => !!s);
    const [sites, history, needs, setup, documents] = await Promise.all([
      siteIds.length ? tx.site.findMany({ where: { organizationId: orgId, id: { in: siteIds } }, select: { id: true, name: true } }) : [],
      tx.auditLog.findMany({ where: { organizationId: orgId, entity: "voucher", entityId: v.id }, orderBy: { seq: "asc" }, select: { action: true, at: true, actorUserId: true, after: true, before: true } }),
      approvalNeedsFor(tx, orgId, v), getSetupStatus(tx, orgId), listEntryDocuments(tx, orgId, v.id),
    ]);
    const needsApproval = needs.required;
    const lastReturn = [...history].reverse().find((h) => h.action === "voucher.return");
    const names = await userNames(tx, [v.createdById, v.submittedById, v.approvedById, v.postedById, v.closedById, ...history.map((h) => h.actorUserId)]);
    const siteName = new Map(sites.map((s) => [s.id, s.name]));
    const avail = isIntentKey(v.intent) ? (await intentAvailability(tx, orgId))[v.intent] : { enabled: false, reason: null };
    return {
      id: v.id, intent: v.intent, voucherType: v.voucherType, status: v.status, version: v.version, date: ymd(v.voucherDate), amount: moneyString(v.totalAmount),
      narration: v.narration, counterparty: v.counterparty, referenceNo: v.referenceNo, closeReason: v.closeReason, createdById: v.createdById,
      number: v.journalEntry?.voucherNumber ?? null, journalEntryId: v.journalEntry?.id ?? null,
      reversal: v.reversalEntry ? { number: v.reversalEntry.voucherNumber, date: ymd(v.reversalEntry.entryDate) } : null,
      people: {
        createdBy: names.get(v.createdById) ?? "", approvedBy: v.approvedById ? names.get(v.approvedById) ?? "" : null,
        postedBy: v.postedById ? names.get(v.postedById) ?? "" : null, closedBy: v.closedById ? names.get(v.closedById) ?? "" : null,
      },
      lines: v.lines.map((l) => ({
        accountId: l.account.id, code: l.account.code, name: l.account.name, nameGu: l.account.nameGu, groupKey: l.account.groupKey,
        debit: moneyString(l.debit), credit: moneyString(l.credit), site: l.siteId ? siteName.get(l.siteId) ?? null : null, narration: l.narration,
      })),
      history: history.map((h) => ({
        action: h.action, at: h.at.toISOString(), by: h.actorUserId ? names.get(h.actorUserId) ?? "" : "",
        reason: (h.after as { reason?: string } | null)?.reason ?? null,
        fileName: (h.after as { fileName?: string } | null)?.fileName ?? (h.before as { fileName?: string } | null)?.fileName ?? null,
      })),
      documents, approvalRules: needs.rules.map((r) => r.name), byPolicy: needs.byPolicy, requireDocument: needs.requireDocument,
      submittedById: v.submittedById, returnReason: v.status === "DRAFT" && lastReturn ? (lastReturn.after as { reason?: string } | null)?.reason ?? null : null,
      payload: payloadFromVoucher(v),
      needsApproval, activated: setup.activated, intentEnabled: avail.enabled, intentReason: avail.reason,
      editableIntent: isIntentKey(v.intent) && v.intent !== "OWNER_CAPITAL_IN" && v.intent !== "OWNER_DRAWINGS" && v.intent !== "OWNER_PAID_EXPENSE" && v.intent !== "OWNER_REIMBURSE",
    };
  });
}

export type EntryDetail = NonNullable<Awaited<ReturnType<typeof getEntry>>>;

/** Everything the entry form needs: usable accounts, sites, which kinds of entry are open, and what "Save" will do. */
export async function entryFormData(ctx: RequestContext) {
  return tenant(ctx, async (tx, orgId) => {
    const [accounts, sites, avail, setup, hints, last, owners] = await Promise.all([
      // Supervisor cash accounts are offered only to their holder (or to people who see every site; ADR-0037).
      tx.account.findMany({ where: { organizationId: orgId, status: "ACTIVE", isGroup: false, book: { kind: "BUSINESS" },
        ...(ctx.auth.allSites ? {} : { OR: [{ custodianMembershipId: null }, { custodianMembershipId: ctx.auth.membershipId }] }) }, orderBy: { code: "asc" },
        select: { id: true, code: true, name: true, nameGu: true, groupKey: true, accountClass: true } }),
      tx.site.findMany({ where: { organizationId: orgId, ...(ctx.auth.allSites ? {} : { id: { in: [...ctx.auth.siteIds] } }) }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } }),
      intentAvailability(tx, orgId), getSetupStatus(tx, orgId), approvalHints(tx, orgId),
      // Default money account: the one this user used last (a convenience, not a policy).
      tx.voucher.findFirst({ where: { organizationId: orgId, createdById: ctx.auth.userId, intent: { in: ["MONEY_IN", "MONEY_OUT"] } }, orderBy: { createdAt: "desc" },
        select: { lines: { select: { accountId: true, account: { select: { groupKey: true } } } } } }),
      // Owner entries use confirmed, active people only (drafts never reach the books).
      tx.businessOwner.findMany({ where: { organizationId: orgId, recordStatus: "CONFIRMED", isActive: true }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, nameGu: true } }),
    ]);
    const lastMoney = last?.lines.find((l) => isMoneyGroup(l.account.groupKey))?.accountId ?? null;
    const canPost = can(ctx.auth, "voucher.post");
    const needsApproval = hints.byPolicy;
    return {
      today: today(), activated: setup.activated, needsApproval, approvalHints: hints,
      /** What the main button does: finish = record now or send for approval; otherwise only drafts can be saved. */
      canFinish: setup.activated && (needsApproval || hints.rules.length > 0 || canPost),
      canPost,
      money: accounts.filter((a) => isMoneyGroup(a.groupKey)),
      others: accounts.filter((a) => !isMoneyGroup(a.groupKey) && !isOwnerFundingGroup(a.groupKey)),
      all: accounts,
      sites, lastMoney, owners,
      intents: Object.fromEntries(Object.entries(avail).map(([k, v]) => [k, { ...v, advanced: INTENTS[k as keyof typeof INTENTS].advanced }])) as Record<string, { enabled: boolean; reason: string | null; advanced: boolean }>,
    };
  });
}

export type EntryFormData = Awaited<ReturnType<typeof entryFormData>>;

// ───────────────────────── Accounts ─────────────────────────

export async function accountsData(ctx: RequestContext) {
  return tenant(ctx, async (tx, orgId) => {
    const [accounts, usage, provisioned, approval, setup] = await Promise.all([
      tx.account.findMany({ where: { organizationId: orgId, book: { kind: "BUSINESS" } }, orderBy: { code: "asc" }, include: { bank: { select: { bankName: true } }, roles: { select: { role: true } } } }),
      tx.journalLine.groupBy({ by: ["accountId"], where: { organizationId: orgId }, _count: { _all: true } }),
      tx.policySetting.findFirst({ where: { organizationId: orgId, key: "coa.provisioned" } }),
      getLatestPolicy(tx, orgId, "coa.templateApproval"), getSetupStatus(tx, orgId),
    ]);
    const used = new Map(usage.map((u) => [u.accountId, u._count._all]));
    return {
      template: provisioned ? (provisioned.value as { templateKey: string; templateVersion: string; status: string }) : null,
      approval: approval ? { approvedByName: approval.value.approvedByName, approvedOn: approval.value.approvedOn } : null,
      activated: setup.activated,
      accounts: accounts.map((a) => ({
        id: a.id, code: a.code, name: a.name, nameGu: a.nameGu ?? "", accountClass: a.accountClass, groupKey: a.groupKey, parentId: a.parentId,
        description: a.description ?? "", isSystem: a.isSystem, isGroup: a.isGroup, status: a.status, postings: used.get(a.id) ?? 0,
        mapped: a.roles.length > 0, isBank: !!a.bank,
      })),
    };
  });
}

export type AccountsData = Awaited<ReturnType<typeof accountsData>>;

export async function accountDetail(ctx: RequestContext, id: string, range: { from: string; to: string }) {
  return tenant(ctx, async (tx, orgId) => {
    const a = await tx.account.findFirst({ where: { id, organizationId: orgId, book: { kind: "BUSINESS" } }, include: { bank: true, parent: { select: { code: true, name: true, nameGu: true } } } });
    if (!a) return null;
    const statement = a.isGroup ? null : await accountStatement(tx, orgId, a.id, range);
    return {
      account: {
        id: a.id, code: a.code, name: a.name, nameGu: a.nameGu, accountClass: a.accountClass, groupKey: a.groupKey, isGroup: a.isGroup, isSystem: a.isSystem, status: a.status,
        description: a.description, parent: a.parent, isMoney: isMoneyGroup(a.groupKey),
        // Bank details beyond the bank name are shown only to people who manage cash and bank accounts.
        bank: a.bank ? { bankName: a.bank.bankName, kind: a.bank.kind, branch: can(ctx.auth, "cashbank.manage") ? a.bank.branch : null,
          last4: a.bank.accountLast4, ifsc: can(ctx.auth, "cashbank.manage") ? a.bank.ifsc : null } : null,
      },
      statement,
    };
  });
}

// ───────────────────────── Cash and bank ─────────────────────────

export async function moneyData(ctx: RequestContext, asOf: string) {
  return tenant(ctx, async (tx, orgId) => {
    const [balances, header, setup] = await Promise.all([
      moneyAccountBalances(tx, orgId, { asOf }),
      tx.account.count({ where: { organizationId: orgId, groupKey: { in: ["cash", "bank"] }, isGroup: true } }),
      getSetupStatus(tx, orgId),
    ]);
    return { ...balances, chartReady: header > 0, activated: setup.activated };
  });
}

// ───────────────────────── Reports ─────────────────────────

export const reportQueries = {
  trialBalance: (ctx: RequestContext, asOf: string) => tenant(ctx, (tx, orgId) => trialBalance(tx, orgId, { asOf })),
  journal: (ctx: RequestContext, from: string, to: string) => tenant(ctx, (tx, orgId) => journalRegister(tx, orgId, { from, to, take: 1000 })),
  moneyBook: (ctx: RequestContext, group: "cash" | "bank", from: string, to: string) => tenant(ctx, (tx, orgId) => moneyBook(tx, orgId, group, { from, to })),
  generalLedger: (ctx: RequestContext, from: string, to: string) => tenant(ctx, (tx, orgId) => generalLedger(tx, orgId, { from, to })),
  opening: (ctx: RequestContext) => tenant(ctx, (tx, orgId) => openingVerification(tx, orgId)),
  periods: (ctx: RequestContext) => tenant(ctx, (tx, orgId) => periodStatus(tx, orgId)),
  checks: (ctx: RequestContext, asOf: string) => tenant(ctx, (tx, orgId) => reconciliationChecks(tx, orgId, { asOf })),
  status: (ctx: RequestContext) => tenant(ctx, (tx, orgId) => getSetupStatus(tx, orgId)),
};

// ───────────────────────── Periods ─────────────────────────

export async function periodsData(ctx: RequestContext) {
  return tenant(ctx, async (tx, orgId) => {
    const [years, history] = await Promise.all([
      periodStatus(tx, orgId),
      tx.auditLog.findMany({ where: { organizationId: orgId, action: { in: ["ledger.period.lock", "ledger.period.reopen"] } }, orderBy: { seq: "desc" }, take: 50,
        select: { action: true, at: true, actorUserId: true, entityId: true, after: true } }),
    ]);
    const names = await userNames(tx, history.map((h) => h.actorUserId));
    return {
      today: today(), years,
      history: history.map((h) => ({ action: h.action, at: h.at.toISOString(), by: h.actorUserId ? names.get(h.actorUserId) ?? "" : "", periodId: h.entityId, reason: (h.after as { reason?: string } | null)?.reason ?? null })),
    };
  });
}

// ───────────────────────── Imports ─────────────────────────

export async function importsData(ctx: RequestContext) {
  return tenant(ctx, async (tx, orgId) => {
    const [sources, batches, migration, setup] = await Promise.all([listSources(tx, orgId), listBatches(tx, orgId), getLatestPolicy(tx, orgId, "migration.strategy"), getSetupStatus(tx, orgId)]);
    const names = await userNames(tx, batches.map((b) => b.createdById));
    return {
      today: today(), activated: setup.activated, migration: migration ? { strategy: migration.value.strategy, cutoverDate: migration.value.cutoverDate } : null,
      sources: sources.filter((s) => !s.isArchived).map((s) => ({ id: s.id, kind: s.kind, name: s.name, batches: s._count.batches })),
      batches: batches.map((b) => ({
        id: b.id, kind: b.kind, status: b.status, extraction: b.extraction, fileName: b.fileName, source: b.source?.name ?? "", rows: b.rowCount, errors: b.errorCount,
        duplicates: b.duplicateCount, createdAt: b.createdAt.toISOString(), createdBy: names.get(b.createdById) ?? "",
      })),
    };
  });
}

export const IMPORT_ROW_PAGE = 100;

export async function importBatchData(ctx: RequestContext, id: string, opts: { page: number; status?: string }) {
  return tenant(ctx, async (tx, orgId) => {
    const b = await tx.importBatch.findFirst({ where: { id, organizationId: orgId }, include: { source: { select: { name: true, kind: true } } } });
    if (!b) return null;
    const rowWhere: Prisma.ImportRowWhereInput = { batchId: b.id, organizationId: orgId, ...(["VALID", "ERROR", "DUPLICATE"].includes(opts.status ?? "") ? { status: opts.status as "VALID" } : {}) };
    const [rows, total, migration, setup] = await Promise.all([
      tx.importRow.findMany({ where: rowWhere, orderBy: { rowNo: "asc" }, skip: (opts.page - 1) * IMPORT_ROW_PAGE, take: IMPORT_ROW_PAGE }),
      tx.importRow.count({ where: rowWhere }), getLatestPolicy(tx, orgId, "migration.strategy"), getSetupStatus(tx, orgId),
    ]);
    const names = await userNames(tx, [b.createdById, b.reviewedById, b.approvedById, b.committedById]);
    const mapping = b.mapping as { header: string[]; fields: Record<string, number | null> };
    return {
      batch: {
        id: b.id, kind: b.kind, status: b.status, extraction: b.extraction, fileName: b.fileName, sha256: b.fileSha256, source: b.source, asOfDate: ymd(b.asOfDate),
        summary: b.summary as null | { rows: number; valid: number; errors: number; duplicates: number; possibleDuplicates: number; totalDebit: string; totalCredit: string; difference: string; balanced: boolean },
        header: mapping.header, fields: mapping.fields, archiveReason: b.archiveReason, voucherId: b.voucherId,
        createdBy: names.get(b.createdById) ?? "", createdById: b.createdById, createdAt: b.createdAt.toISOString(),
        reviewedBy: b.reviewedById ? names.get(b.reviewedById) ?? "" : null, reviewedById: b.reviewedById, reviewedAt: b.reviewedAt?.toISOString() ?? null,
        approvedBy: b.approvedById ? names.get(b.approvedById) ?? "" : null, approvedAt: b.approvedAt?.toISOString() ?? null,
        committedBy: b.committedById ? names.get(b.committedById) ?? "" : null,
      },
      fieldSpec: IMPORT_FIELDS[b.kind].map((f) => ({ key: f.key, required: f.required })),
      rows: rows.map((r) => ({ rowNo: r.rowNo, status: r.status, raw: r.raw as string[], sourceRef: r.sourceRef, errors: (r.errors as string[] | null) ?? [], warnings: (r.warnings as string[] | null) ?? [] })),
      total, pages: Math.max(1, Math.ceil(total / IMPORT_ROW_PAGE)),
      migration: migration ? { strategy: migration.value.strategy, cutoverDate: migration.value.cutoverDate } : null, activated: setup.activated,
    };
  });
}

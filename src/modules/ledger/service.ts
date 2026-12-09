import "server-only";
import { createHash } from "node:crypto";
import type { Tx } from "@/server/db";
import { recordAudit } from "@/server/audit/service";
import { AppError } from "@/server/authz/errors";
import { moneyString } from "@/lib/money";
import { fiscalYearStarting, monthlyPeriods } from "./fiscal";
import { checkLines, postEntryInput, type PostEntryInput, type VoucherTypeKey } from "./validation";

/**
 * The ledger module is the ONLY writer of journal_entry / journal_line (ADR-0002, ADR-0028).
 * Every function takes the caller's transaction so a posting commits atomically with its source document.
 * The database re-checks every rule (migration 20261209120000_ledger_core).
 */

export type Actor = { orgId: string; userId: string; ip?: string | null; userAgent?: string | null; requestId?: string | null };

const day = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
export const toYmd = (d: Date) => d.toISOString().slice(0, 10);

/** Neutral voucher-number prefixes; an organization may override them through policy (M6). */
const DEFAULT_PREFIX: Record<VoucherTypeKey, string> = {
  RECEIPT: "RV", PAYMENT: "PV", CONTRA: "CV", JOURNAL: "JV", OPENING: "OB", REVERSAL: "RE",
};

// ───────────────────────── Books ─────────────────────────

export async function ensureBusinessBook(tx: Tx, orgId: string) {
  const existing = await tx.book.findFirst({ where: { organizationId: orgId, kind: "BUSINESS" } });
  if (existing) return existing;
  return tx.book.create({ data: { organizationId: orgId, kind: "BUSINESS", name: "Business" } });
}

// ───────────────────────── Financial years & periods ─────────────────────────

export async function createFiscalYear(tx: Tx, actor: Actor, input: { startYear: number; startMonth: number }) {
  const span = fiscalYearStarting(input.startYear, input.startMonth);
  const overlapping = await tx.fiscalYear.findFirst({
    where: { organizationId: actor.orgId, startDate: { lte: day(span.end) }, endDate: { gte: day(span.start) } },
  });
  if (overlapping) throw new AppError("CONFLICT", "ledger_fy_overlap");
  const fy = await tx.fiscalYear.create({
    data: { organizationId: actor.orgId, label: span.label, startDate: day(span.start), endDate: day(span.end) },
  });
  await tx.accountingPeriod.createMany({
    data: monthlyPeriods(span.start).map((p) => ({
      organizationId: actor.orgId, fiscalYearId: fy.id, periodNo: p.periodNo, startDate: day(p.start), endDate: day(p.end),
    })),
  });
  await recordAudit(tx, { ...auditBase(actor), action: "ledger.fiscal_year.create", entity: "fiscal_year", entityId: fy.id, after: span });
  return fy;
}

export async function setPeriodStatus(tx: Tx, actor: Actor, input: { periodId: string; status: "OPEN" | "LOCKED"; reason: string }) {
  // Row lock first: a lock waits for in-flight postings into this period to commit (they hold FOR SHARE),
  // and the status read below is then current.
  await tx.$queryRaw`SELECT id FROM accounting_period WHERE organization_id = ${actor.orgId}::uuid AND id = ${input.periodId}::uuid FOR UPDATE`;
  const p = await tx.accountingPeriod.findFirst({ where: { id: input.periodId, organizationId: actor.orgId }, include: { fiscalYear: true } });
  if (!p) throw new AppError("NOT_FOUND");
  if (p.status === input.status) return p;
  if (input.status === "OPEN" && p.fiscalYear.status === "CLOSED") throw new AppError("CONFLICT", "ledger_fy_closed");
  const updated = await tx.accountingPeriod.update({
    where: { id: p.id },
    data: input.status === "LOCKED"
      ? { status: "LOCKED", lockedAt: new Date(), lockedById: actor.userId }
      : { status: "OPEN", lockedAt: null, lockedById: null },
  });
  await recordAudit(tx, {
    ...auditBase(actor),
    action: input.status === "LOCKED" ? "ledger.period.lock" : "ledger.period.reopen",
    entity: "accounting_period", entityId: p.id,
    before: { status: p.status }, after: { status: input.status, reason: input.reason },
  });
  return updated;
}

async function openPeriodFor(tx: Tx, orgId: string, entryDate: string) {
  const p = await tx.accountingPeriod.findFirst({
    where: { organizationId: orgId, startDate: { lte: day(entryDate) }, endDate: { gte: day(entryDate) } },
    include: { fiscalYear: true },
  });
  if (!p) throw new AppError("VALIDATION", "ledger_no_period");
  if (p.status !== "OPEN" || p.fiscalYear.status !== "OPEN") throw new AppError("CONFLICT", "ledger_period_locked");
  return p;
}

// ───────────────────────── Numbering ─────────────────────────

/** Gap-free: the counter row is locked until the posting transaction ends; a rollback returns the number. */
async function nextNumber(tx: Tx, orgId: string, type: VoucherTypeKey, fyLabel: string): Promise<string> {
  const key = `${type}:${fyLabel}`;
  const rows = await tx.$queryRaw<{ n: bigint }[]>`
    INSERT INTO number_sequence (organization_id, key, next) VALUES (${orgId}::uuid, ${key}, 2)
    ON CONFLICT (organization_id, key) DO UPDATE SET next = number_sequence.next + 1
    RETURNING next - 1 AS n`;
  const n = rows[0]!.n;
  return `${DEFAULT_PREFIX[type]}/${fyLabel}/${String(n).padStart(4, "0")}`;
}

// ───────────────────────── Posting ─────────────────────────

export type PostedEntry = { id: string; voucherNumber: string; replayed: boolean };

function requestHash(v: unknown): string {
  return createHash("sha256").update(JSON.stringify(v)).digest("hex");
}

/** Serializes concurrent requests with the same idempotency key inside this organization. */
async function lockKey(tx: Tx, orgId: string, key: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${orgId}:${key}`}, 0))`;
}

async function findReplay(tx: Tx, orgId: string, key: string, hash: string): Promise<PostedEntry | null> {
  const prior = await tx.journalEntry.findFirst({ where: { organizationId: orgId, idempotencyKey: key } });
  if (!prior) return null;
  if (prior.requestHash !== hash) throw new AppError("CONFLICT", "ledger_idempotency_mismatch");
  return { id: prior.id, voucherNumber: prior.voucherNumber, replayed: true };
}

async function assertPostableAccounts(tx: Tx, orgId: string, bookId: string, accountIds: string[]) {
  const unique = [...new Set(accountIds)];
  const accounts = await tx.account.findMany({ where: { organizationId: orgId, id: { in: unique } } });
  if (accounts.length !== unique.length) throw new AppError("VALIDATION", "ledger_account_unusable");
  for (const a of accounts) {
    if (a.bookId !== bookId || a.status !== "ACTIVE" || a.isGroup) throw new AppError("VALIDATION", "ledger_account_unusable");
  }
}

async function insertEntry(
  tx: Tx,
  actor: Actor,
  e: {
    bookId: string; periodId: string; entryDate: string; voucherType: VoucherTypeKey; voucherNumber: string;
    intent: string; affectsPnl: boolean; narration: string | null; source: { type: string; id: string } | null;
    idempotencyKey: string; requestHash: string; reversalOfId: string | null; templateVersion: string | null;
    approvedById: string | null; total: string;
    lines: { accountId: string; debit: string; credit: string; siteId: string | null; narration: string | null }[];
  },
) {
  const entry = await tx.journalEntry.create({
    data: {
      organizationId: actor.orgId, bookId: e.bookId, periodId: e.periodId, entryDate: day(e.entryDate),
      voucherType: e.voucherType, voucherNumber: e.voucherNumber, intent: e.intent, affectsPnl: e.affectsPnl,
      narration: e.narration, sourceType: e.source?.type ?? null, sourceId: e.source?.id ?? null,
      idempotencyKey: e.idempotencyKey, requestHash: e.requestHash, lineCount: e.lines.length, totalAmount: e.total,
      reversalOfId: e.reversalOfId, templateVersion: e.templateVersion, postedById: actor.userId,
      approvedById: e.approvedById, approvedAt: e.approvedById ? new Date() : null,
    },
  });
  await tx.journalLine.createMany({
    data: e.lines.map((l, i) => ({
      organizationId: actor.orgId, entryId: entry.id, lineNo: i + 1, accountId: l.accountId,
      debit: l.debit, credit: l.credit, siteId: l.siteId, narration: l.narration,
    })),
  });
  // Run the deferred database checks now, so a violation surfaces here (mapped) rather than at commit.
  await tx.$executeRawUnsafe("SET CONSTRAINTS journal_entry_balanced, journal_line_balanced IMMEDIATE");
  return entry;
}

/**
 * Posts one balanced journal entry. Idempotent: the same key + same request returns the existing entry;
 * the same key with a different request is rejected.
 */
export async function postEntry(tx: Tx, actor: Actor, raw: PostEntryInput, opts: { bookId?: string } = {}): Promise<PostedEntry> {
  const parsed = postEntryInput.safeParse(raw);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.issues[0]?.message.startsWith("ledger_") ? parsed.error.issues[0].message : "VALIDATION");
  const input = parsed.data;
  const lines = input.lines.map((l) => ({
    accountId: l.accountId, debit: moneyString(l.debit), credit: moneyString(l.credit),
    siteId: l.siteId ?? null, narration: l.narration ?? null,
  }));
  const check = checkLines(lines);
  if (!check.ok) throw new AppError("VALIDATION", check.code);

  const bookId = opts.bookId ?? (await ensureBusinessBook(tx, actor.orgId)).id;
  // Canonical fingerprint: every field explicit (absent = null), amounts normalized to paise,
  // fixed key order — so equivalent requests hash equally and any material difference does not.
  const hash = requestHash([
    "post/v1", bookId, input.entryDate, input.voucherType, input.intent, input.affectsPnl, input.narration ?? null,
    input.source ? [input.source.type, input.source.id] : null, input.templateVersion ?? null, input.approvedById ?? null,
    lines.map((l) => [l.accountId, l.debit, l.credit, l.siteId, l.narration]),
  ]);
  await lockKey(tx, actor.orgId, input.idempotencyKey);
  const replay = await findReplay(tx, actor.orgId, input.idempotencyKey, hash);
  if (replay) return replay;

  await assertPostableAccounts(tx, actor.orgId, bookId, lines.map((l) => l.accountId));
  const period = await openPeriodFor(tx, actor.orgId, input.entryDate);
  const voucherNumber = await nextNumber(tx, actor.orgId, input.voucherType, period.fiscalYear.label);
  const entry = await insertEntry(tx, actor, {
    bookId, periodId: period.id, entryDate: input.entryDate, voucherType: input.voucherType, voucherNumber,
    intent: input.intent, affectsPnl: input.affectsPnl, narration: input.narration ?? null, source: input.source ?? null,
    idempotencyKey: input.idempotencyKey, requestHash: hash, reversalOfId: null,
    templateVersion: input.templateVersion ?? null, approvedById: input.approvedById ?? null,
    total: moneyString(check.total), lines,
  });
  await recordAudit(tx, {
    ...auditBase(actor), action: "ledger.entry.post", entity: "journal_entry", entityId: entry.id,
    after: { voucherNumber, voucherType: input.voucherType, entryDate: input.entryDate, intent: input.intent, total: moneyString(check.total), lines: lines.length },
  });
  return { id: entry.id, voucherNumber, replayed: false };
}

/** Posts the mirror entry (debits ↔ credits) and marks the original REVERSED. The original is never edited otherwise. */
export async function reverseEntry(
  tx: Tx, actor: Actor, input: { entryId: string; reversalDate: string; reason: string; idempotencyKey: string },
): Promise<PostedEntry> {
  if (input.reason.trim().length < 3) throw new AppError("VALIDATION", "ledger_reason_required");
  const hash = requestHash(["reverse/v1", input.entryId, input.reversalDate, input.reason.trim()]);
  await lockKey(tx, actor.orgId, input.idempotencyKey);
  const replay = await findReplay(tx, actor.orgId, input.idempotencyKey, hash);
  if (replay) return replay;

  await tx.$queryRaw`SELECT id FROM journal_entry WHERE organization_id = ${actor.orgId}::uuid AND id = ${input.entryId}::uuid FOR UPDATE`;
  const orig = await tx.journalEntry.findFirst({
    where: { organizationId: actor.orgId, id: input.entryId }, include: { lines: { orderBy: { lineNo: "asc" } } },
  });
  if (!orig) throw new AppError("NOT_FOUND");
  if (orig.status !== "POSTED") throw new AppError("CONFLICT", "ledger_already_reversed");
  if (orig.reversalOfId) throw new AppError("CONFLICT", "ledger_reversal_of_reversal");

  const period = await openPeriodFor(tx, actor.orgId, input.reversalDate);
  const voucherNumber = await nextNumber(tx, actor.orgId, "REVERSAL", period.fiscalYear.label);
  const entry = await insertEntry(tx, actor, {
    bookId: orig.bookId, periodId: period.id, entryDate: input.reversalDate, voucherType: "REVERSAL", voucherNumber,
    intent: orig.intent, affectsPnl: orig.affectsPnl, narration: input.reason.trim(), source: null,
    idempotencyKey: input.idempotencyKey, requestHash: hash, reversalOfId: orig.id, templateVersion: orig.templateVersion,
    approvedById: null, total: moneyString(orig.totalAmount),
    lines: orig.lines.map((l) => ({
      accountId: l.accountId, debit: moneyString(l.credit), credit: moneyString(l.debit), siteId: l.siteId, narration: l.narration,
    })),
  });
  await tx.journalEntry.update({ where: { id: orig.id }, data: { status: "REVERSED" } });
  await recordAudit(tx, {
    ...auditBase(actor), action: "ledger.entry.reverse", entity: "journal_entry", entityId: orig.id,
    before: { status: "POSTED", voucherNumber: orig.voucherNumber },
    after: { status: "REVERSED", reversalId: entry.id, reversalNumber: voucherNumber, reason: input.reason.trim() },
  });
  return { id: entry.id, voucherNumber, replayed: false };
}

function auditBase(a: Actor) {
  return { orgId: a.orgId, actorUserId: a.userId, ip: a.ip ?? null, userAgent: a.userAgent ?? null, requestId: a.requestId ?? null };
}

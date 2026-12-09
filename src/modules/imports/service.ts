import "server-only";
import { createHash } from "node:crypto";
import type { Tx } from "@/server/db";
import { recordAudit } from "@/server/audit/service";
import { AppError } from "@/server/authz/errors";
import { money, moneyString } from "@/lib/money";
import { ensureBusinessBook, type Actor } from "@/modules/ledger/service";
import { assertAccountingActive, auditBase, getPolicy } from "@/modules/setup/service";
import { postVoucher } from "@/modules/vouchers/service";
import { isValidYmd } from "@/modules/ledger/fiscal";
import type { ExtractionMethod, SourceKind } from "@/generated/prisma/enums";
import { parseCsv, readXlsx } from "./parse";
import { IMPORT_FIELDS, autoMapping, fingerprint, normalizeAmount, normalizeDate, type ImportKindKey, type Mapping } from "./spec";

/**
 * Historical data migration — source-independent staging (docs/migration-foundation.md).
 * Register source → upload or enter rows (provenance kept per row) → map → validate (dry run, no ledger writes)
 * → review (required for transcribed / AI-extracted rows) → approve → commit through the voucher + ledger engine.
 * Commit exists only for OPENING_BALANCES behind gate G6 at the approved cutover date; historical transactions stay
 * in staging or can be archived. Nothing is invented: missing dates, amounts, accounts are errors, never defaults.
 * Similar rows from different sources are flagged for review, never merged.
 */

import { MAX_IMPORT_BYTES, MAX_IMPORT_ROWS } from "./limits";
export { MAX_IMPORT_BYTES, MAX_IMPORT_ROWS };
const LIVE = ["STAGED", "VALIDATED", "APPROVED"] as const;

// ───────────── Sources ─────────────

export type SourceInput = { kind: SourceKind; name: string; description?: string | null; coversFrom?: string | null; coversTo?: string | null; custodian?: string | null };

export async function registerSource(tx: Tx, actor: Actor, input: SourceInput) {
  const name = input.name.trim();
  if (name.length < 2) throw new AppError("VALIDATION", "errors.required", { name: ["errors.required"] });
  for (const d of [input.coversFrom, input.coversTo]) if (d && !isValidYmd(d)) throw new AppError("VALIDATION", "import_err_date");
  const row = await tx.importSource.create({
    data: {
      organizationId: actor.orgId, kind: input.kind, name: name.slice(0, 120), description: input.description?.trim().slice(0, 500) || null,
      coversFrom: input.coversFrom ? new Date(`${input.coversFrom}T00:00:00.000Z`) : null, coversTo: input.coversTo ? new Date(`${input.coversTo}T00:00:00.000Z`) : null,
      custodian: input.custodian?.trim().slice(0, 120) || null, createdById: actor.userId,
    },
  });
  await recordAudit(tx, { ...auditBase(actor), action: "import.source.register", entity: "import_source", entityId: row.id, after: row });
  return row;
}

export async function listSources(tx: Tx, orgId: string) {
  return tx.importSource.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: "asc" }, include: { _count: { select: { batches: true } } } });
}

async function liveSource(tx: Tx, orgId: string, sourceId: string) {
  const src = await tx.importSource.findFirst({ where: { id: sourceId, organizationId: orgId } });
  if (!src) throw new AppError("NOT_FOUND");
  if (src.isArchived) throw new AppError("CONFLICT", "import_source_archived");
  return src;
}

// ───────────── Reading and validation ─────────────

function readRows(fileName: string, bytes: Uint8Array): string[][] {
  if (bytes.byteLength > MAX_IMPORT_BYTES) throw new AppError("VALIDATION", "import_file_too_large");
  const lower = fileName.toLowerCase();
  try {
    if (lower.endsWith(".xlsx")) return readXlsx(bytes);
    if (lower.endsWith(".csv")) return parseCsv(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch (e) {
    if (e instanceof Error && e.message === "import_file_too_large") throw new AppError("VALIDATION", "import_file_too_large");
    throw new AppError("VALIDATION", "import_file_unreadable");
  }
  throw new AppError("VALIDATION", "import_file_type");
}

type Staged = { raw: string[]; sourceRef: string | null };
type RowResult = Staged & { rowNo: number; normalized: Record<string, string | null>; status: "VALID" | "ERROR" | "DUPLICATE"; errors: string[]; warnings: string[]; fingerprint: string };

async function validateRows(tx: Tx, orgId: string, kind: ImportKindKey, rows: Staged[], mapping: Mapping, batchId: string | null) {
  const accounts = await tx.account.findMany({ where: { organizationId: orgId, book: { kind: "BUSINESS" } } });
  const byCode = new Map(accounts.map((a) => [a.code.toUpperCase(), a]));
  const siteByCode = new Map((await tx.site.findMany({ where: { organizationId: orgId } })).map((s) => [s.code.toUpperCase(), s]));
  const notThis = batchId ? { NOT: { batchId } } : {};
  const committedFps = new Set((await tx.importRow.findMany({ where: { organizationId: orgId, batch: { status: "COMMITTED", kind }, ...notThis }, select: { fingerprint: true } })).map((r) => r.fingerprint));
  const otherLive = new Set((await tx.importRow.findMany({ where: { organizationId: orgId, batch: { status: { in: [...LIVE] }, kind }, ...notThis }, select: { fingerprint: true } })).map((r) => r.fingerprint));
  const seen = new Set<string>();
  const results: RowResult[] = [];
  let dr = money("0");
  let cr = money("0");
  const byClass: Record<string, { debit: string; credit: string }> = {};
  for (const [i, row] of rows.entries()) {
    const get = (k: string) => { const idx = mapping[k]; return idx == null ? "" : (row.raw[idx] ?? "").trim(); };
    const errors: string[] = [];
    const warnings: string[] = [];
    const n: Record<string, string | null> = {};
    const code = get("account_code").toUpperCase();
    const acc = byCode.get(code);
    if (!code) errors.push("import_err_account_missing");
    else if (!acc) errors.push("import_err_account_unknown");
    else if (acc.isGroup || acc.status !== "ACTIVE") errors.push("import_err_account_unusable");
    n.account_code = code || null;
    const d = normalizeAmount(get("debit"));
    const c = normalizeAmount(get("credit"));
    if (!d.ok || !c.ok) errors.push("import_err_amount");
    n.debit = d.ok ? d.value : null;
    n.credit = c.ok ? c.value : null;
    if (d.ok && c.ok && (d.value === null) === (c.value === null)) errors.push("import_err_one_side");
    const siteCode = get("site_code").toUpperCase();
    if (siteCode && !siteByCode.has(siteCode)) errors.push("import_err_site_unknown");
    n.site_code = siteCode || null;
    n.narration = get("narration") || null;
    if (kind === "HISTORICAL_TRANSACTIONS") {
      const date = normalizeDate(get("date"));
      if (!date || !isValidYmd(date)) errors.push("import_err_date");
      n.date = date;
      n.reference = get("reference") || null;
      if (!n.reference) errors.push("import_err_reference");
    }
    const fp = fingerprint(kind, n);
    let status: RowResult["status"] = errors.length ? "ERROR" : "VALID";
    if (status === "VALID" && (seen.has(fp) || committedFps.has(fp))) { status = "DUPLICATE"; errors.push(seen.has(fp) ? "import_err_duplicate_in_file" : "import_err_duplicate_committed"); }
    if (status === "VALID" && otherLive.has(fp)) warnings.push("import_warn_possible_duplicate");
    seen.add(fp);
    if (status === "VALID" && acc) {
      const rd = money(n.debit ?? "0");
      const rc = money(n.credit ?? "0");
      dr = dr.plus(rd);
      cr = cr.plus(rc);
      const k = (byClass[acc.accountClass] ??= { debit: "0.00", credit: "0.00" });
      k.debit = moneyString(money(k.debit).plus(rd));
      k.credit = moneyString(money(k.credit).plus(rc));
    }
    results.push({ ...row, rowNo: i + 1, normalized: n, status, errors, warnings, fingerprint: fp });
  }
  const summary = {
    rows: results.length, valid: results.filter((r) => r.status === "VALID").length,
    errors: results.filter((r) => r.status === "ERROR").length, duplicates: results.filter((r) => r.status === "DUPLICATE").length,
    possibleDuplicates: results.filter((r) => r.warnings.length).length,
    totalDebit: moneyString(dr), totalCredit: moneyString(cr), difference: moneyString(dr.minus(cr).abs()), balanced: dr.equals(cr), byClass,
  };
  return { results, summary };
}

export type ImportSummary = Awaited<ReturnType<typeof validateRows>>["summary"];

async function revalidate(tx: Tx, actor: Actor, batchId: string, rows: Staged[], mapping: Mapping) {
  const batch = await tx.importBatch.findFirstOrThrow({ where: { id: batchId, organizationId: actor.orgId } });
  const { results, summary } = await validateRows(tx, actor.orgId, batch.kind, rows, mapping, batchId);
  await tx.importRow.deleteMany({ where: { batchId } });
  for (let i = 0; i < results.length; i += 500) {
    await tx.importRow.createMany({
      data: results.slice(i, i + 500).map((r) => ({
        organizationId: actor.orgId, batchId, rowNo: r.rowNo, raw: r.raw, normalized: r.normalized, status: r.status, sourceRef: r.sourceRef,
        errors: r.errors.length ? r.errors : undefined, warnings: r.warnings.length ? r.warnings : undefined, fingerprint: r.fingerprint,
      })),
    });
  }
  await tx.importBatch.update({
    where: { id: batchId },
    data: { status: "VALIDATED", rowCount: summary.rows, errorCount: summary.errors, duplicateCount: summary.duplicates, summary, mapping: { ...(batch.mapping as object), fields: mapping }, approvedById: null, approvedAt: null },
  });
  await recordAudit(tx, { ...auditBase(actor), action: "import.validate", entity: "import_batch", entityId: batchId, after: summary });
  return summary;
}

async function createBatch(tx: Tx, actor: Actor, input: { sourceId: string; kind: ImportKindKey; fileName: string; sha: string; header: string[]; mapping: Mapping; asOfDate: string | null; extraction: ExtractionMethod; rows: Staged[] }) {
  if (input.rows.length === 0) throw new AppError("VALIDATION", "import_file_empty");
  if (input.rows.length > MAX_IMPORT_ROWS) throw new AppError("VALIDATION", "import_too_many_rows");
  if (input.kind === "OPENING_BALANCES" && (!input.asOfDate || !isValidYmd(input.asOfDate))) throw new AppError("VALIDATION", "import_as_of_required");
  await liveSource(tx, actor.orgId, input.sourceId);
  const live = await tx.importBatch.findFirst({ where: { organizationId: actor.orgId, kind: input.kind, fileSha256: input.sha, NOT: { status: "CANCELLED" } } });
  if (live) throw new AppError("CONFLICT", "import_same_file");
  const batch = await tx.importBatch.create({
    data: {
      organizationId: actor.orgId, sourceId: input.sourceId, kind: input.kind, extraction: input.extraction, fileName: input.fileName.slice(0, 200), fileSha256: input.sha,
      mapping: { header: input.header, fields: input.mapping }, asOfDate: input.asOfDate ? new Date(`${input.asOfDate}T00:00:00.000Z`) : null, createdById: actor.userId,
    },
  });
  await recordAudit(tx, { ...auditBase(actor), action: "import.stage", entity: "import_batch", entityId: batch.id,
    after: { kind: input.kind, sourceId: input.sourceId, extraction: input.extraction, fileName: input.fileName, sha256: input.sha, rows: input.rows.length } });
  const missingFields = IMPORT_FIELDS[input.kind].filter((f) => f.required && input.mapping[f.key] == null).map((f) => f.key);
  // Rows are always staged (so the mapping can be fixed without re-uploading); missing fields show as row errors.
  const summary = await revalidate(tx, actor, batch.id, input.rows, input.mapping);
  return { batch, missingFields, summary };
}

/** Stages a CSV/XLSX file from a registered source. Provenance: file hash + "file#row N" on every row. */
export async function stageImport(tx: Tx, actor: Actor, input: { sourceId: string; kind: ImportKindKey; fileName: string; bytes: Uint8Array; asOfDate: string | null; mapping?: Mapping; extraction?: ExtractionMethod }) {
  const all = readRows(input.fileName, input.bytes);
  if (all.length < 2) throw new AppError("VALIDATION", "import_file_empty");
  const [header, ...rows] = all;
  return createBatch(tx, actor, {
    sourceId: input.sourceId, kind: input.kind, fileName: input.fileName, sha: createHash("sha256").update(input.bytes).digest("hex"),
    header: header!, mapping: input.mapping ?? autoMapping(input.kind, header!), asOfDate: input.asOfDate, extraction: input.extraction ?? "FILE_PARSE",
    rows: rows.map((raw, i) => ({ raw, sourceRef: `${input.fileName.slice(0, 120)}#row ${i + 2}` })),
  });
}

/**
 * Stages rows typed in by a person (manual entry or transcription of paper / WhatsApp / receipts) or produced by an
 * extraction tool. Each row may carry its own source reference (page, message date, receipt number).
 */
export async function stageManual(tx: Tx, actor: Actor, input: { sourceId: string; kind: ImportKindKey; asOfDate: string | null; extraction: Exclude<ExtractionMethod, "FILE_PARSE">; label: string; rows: (Record<string, string> & { source_ref?: string })[] }) {
  const header = IMPORT_FIELDS[input.kind].map((f) => f.key);
  const mapping = Object.fromEntries(header.map((k, i) => [k, i])) as Mapping;
  const rows = input.rows.map((r) => ({ raw: header.map((k) => (r[k] ?? "").toString()), sourceRef: r.source_ref?.trim().slice(0, 200) || null }));
  const sha = createHash("sha256").update(JSON.stringify([input.kind, input.sourceId, rows])).digest("hex");
  return createBatch(tx, actor, { sourceId: input.sourceId, kind: input.kind, fileName: input.label.trim().slice(0, 120) || "manual entry", sha, header, mapping, asOfDate: input.asOfDate, extraction: input.extraction, rows });
}

async function loadBatch(tx: Tx, orgId: string, batchId: string) {
  const batch = await tx.importBatch.findFirst({ where: { id: batchId, organizationId: orgId }, include: { rows: { orderBy: { rowNo: "asc" } } } });
  if (!batch) throw new AppError("NOT_FOUND");
  return batch;
}

/** Changes the column mapping and validates again (dry run: nothing reaches the ledger). */
export async function remapImport(tx: Tx, actor: Actor, batchId: string, mapping: Mapping) {
  const batch = await loadBatch(tx, actor.orgId, batchId);
  if (!(LIVE as readonly string[]).includes(batch.status)) throw new AppError("CONFLICT", "import_not_editable");
  if (IMPORT_FIELDS[batch.kind].some((f) => f.required && mapping[f.key] == null)) throw new AppError("VALIDATION", "import_mapping_incomplete");
  return revalidate(tx, actor, batchId, batch.rows.map((r) => ({ raw: r.raw as string[], sourceRef: r.sourceRef })), mapping);
}

/** Records that a person checked the extracted / transcribed rows against the original source. Not an approval. */
export async function reviewImport(tx: Tx, actor: Actor, batchId: string) {
  const batch = await loadBatch(tx, actor.orgId, batchId);
  if (batch.status !== "VALIDATED") throw new AppError("CONFLICT", "import_not_validated");
  await tx.importBatch.update({ where: { id: batchId }, data: { reviewedById: actor.userId, reviewedAt: new Date() } });
  await recordAudit(tx, { ...auditBase(actor), action: "import.review", entity: "import_batch", entityId: batchId, after: { extraction: batch.extraction } });
}

export async function approveImport(tx: Tx, actor: Actor, batchId: string, opts: { acknowledgePossibleDuplicates?: boolean } = {}) {
  const batch = await loadBatch(tx, actor.orgId, batchId);
  if (batch.status !== "VALIDATED") throw new AppError("CONFLICT", "import_not_validated");
  const s = batch.summary as ImportSummary | null;
  if (!s || s.errors > 0 || s.duplicates > 0 || s.valid === 0) throw new AppError("CONFLICT", "import_has_errors");
  if (batch.kind === "OPENING_BALANCES" && !s.balanced) throw new AppError("CONFLICT", "import_not_balanced");
  if ((batch.extraction === "AI_EXTRACTED" || batch.extraction === "HUMAN_TRANSCRIPTION") && !batch.reviewedAt) throw new AppError("CONFLICT", "import_needs_review");
  // AI-extracted data: the reviewer and the approver must be people, and the approver is not the person who reviewed it.
  if (batch.extraction === "AI_EXTRACTED" && batch.reviewedById === actor.userId) throw new AppError("FORBIDDEN", "import_review_approve_same_person");
  if (s.possibleDuplicates > 0 && !opts.acknowledgePossibleDuplicates) throw new AppError("CONFLICT", "import_possible_duplicates");
  await tx.importBatch.update({ where: { id: batchId }, data: { status: "APPROVED", approvedById: actor.userId, approvedAt: new Date() } });
  await recordAudit(tx, { ...auditBase(actor), action: "import.approve", entity: "import_batch", entityId: batchId, after: { ...s, acknowledgedPossibleDuplicates: !!opts.acknowledgePossibleDuplicates } });
}

/** Posts an approved opening-balance batch as ONE opening voucher. Requires gate G6, active accounting and no overlap. */
export async function commitImport(tx: Tx, actor: Actor, batchId: string) {
  await tx.$queryRaw`SELECT id FROM import_batch WHERE organization_id = ${actor.orgId}::uuid AND id = ${batchId}::uuid FOR UPDATE`;
  const batch = await tx.importBatch.findFirst({ where: { id: batchId, organizationId: actor.orgId }, include: { rows: { where: { status: "VALID" }, orderBy: { rowNo: "asc" } } } });
  if (!batch) throw new AppError("NOT_FOUND");
  if (batch.status !== "APPROVED") throw new AppError("CONFLICT", "import_not_approved");
  if (batch.kind !== "OPENING_BALANCES") throw new AppError("CONFLICT", "import_history_commit_disabled");
  await assertAccountingActive(tx, actor.orgId);
  const strategy = await getPolicy(tx, actor.orgId, "migration.strategy");
  if (!strategy) throw new AppError("CONFLICT", "import_gate_closed");
  if (strategy.strategy === "FULL_HISTORY") throw new AppError("CONFLICT", "import_strategy_mismatch");
  const asOf = batch.asOfDate!.toISOString().slice(0, 10);
  if (asOf !== strategy.cutoverDate) throw new AppError("CONFLICT", "import_as_of_not_cutover");
  // Anti-double-counting: opening balances summarise everything before the cutover, so no other entry may exist before it.
  const before = await tx.journalEntry.count({ where: { organizationId: actor.orgId, entryDate: { lt: batch.asOfDate! }, book: { kind: "BUSINESS" } } });
  if (before > 0) throw new AppError("CONFLICT", "import_overlap_existing_entries");
  // Re-validate against today's chart before posting (accounts may have changed since approval).
  const { summary, results } = await validateRows(tx, actor.orgId, "OPENING_BALANCES", batch.rows.map((r) => ({ raw: r.raw as string[], sourceRef: r.sourceRef })), (batch.mapping as { fields: Mapping }).fields, batchId);
  if (summary.errors || summary.duplicates || !summary.balanced) throw new AppError("CONFLICT", "import_changed_since_approval");
  const book = await ensureBusinessBook(tx, actor.orgId);
  const accounts = new Map((await tx.account.findMany({ where: { organizationId: actor.orgId, bookId: book.id } })).map((a) => [a.code.toUpperCase(), a.id]));
  const sites = new Map((await tx.site.findMany({ where: { organizationId: actor.orgId } })).map((s) => [s.code.toUpperCase(), s.id]));
  const voucher = await tx.voucher.create({
    data: {
      organizationId: actor.orgId, bookId: book.id, voucherType: "OPENING", intent: "OPENING_BALANCE", voucherDate: batch.asOfDate!,
      narration: `Opening balances (import ${batch.fileName})`, totalAmount: summary.totalDebit, createdById: actor.userId, importBatchId: batch.id,
      lines: { create: results.map((r, i) => ({
        lineNo: i + 1, accountId: accounts.get(r.normalized.account_code!)!,
        debit: r.normalized.debit ?? "0", credit: r.normalized.credit ?? "0",
        siteId: r.normalized.site_code ? sites.get(r.normalized.site_code) ?? null : null, narration: r.normalized.narration,
      })) },
    },
  });
  if (batch.approvedById) await tx.voucher.update({ where: { id: voucher.id }, data: { status: "APPROVED", approvedById: batch.approvedById, approvedAt: batch.approvedAt } });
  await postVoucher(tx, actor, voucher.id, { opening: true });
  await tx.importBatch.update({ where: { id: batchId }, data: { status: "COMMITTED", committedById: actor.userId, committedAt: new Date(), voucherId: voucher.id } });
  await recordAudit(tx, { ...auditBase(actor), action: "import.commit", entity: "import_batch", entityId: batchId, after: { voucherId: voucher.id, totalDebit: summary.totalDebit } });
  return { voucherId: voucher.id };
}

export async function cancelImport(tx: Tx, actor: Actor, batchId: string) {
  const batch = await tx.importBatch.findFirst({ where: { id: batchId, organizationId: actor.orgId } });
  if (!batch) throw new AppError("NOT_FOUND");
  if (!(LIVE as readonly string[]).includes(batch.status)) throw new AppError("CONFLICT", "import_not_editable");
  await tx.importBatch.update({ where: { id: batchId }, data: { status: "CANCELLED" } });
  await recordAudit(tx, { ...auditBase(actor), action: "import.cancel", entity: "import_batch", entityId: batchId });
}

/** Keeps a batch for reference without posting it (e.g. history covered by opening balances). Frozen afterwards. */
export async function archiveImport(tx: Tx, actor: Actor, batchId: string, reason: string) {
  const batch = await tx.importBatch.findFirst({ where: { id: batchId, organizationId: actor.orgId } });
  if (!batch) throw new AppError("NOT_FOUND");
  if (!(LIVE as readonly string[]).includes(batch.status)) throw new AppError("CONFLICT", "import_not_editable");
  if (reason.trim().length < 3) throw new AppError("VALIDATION", "ledger_reason_required");
  await tx.importBatch.update({ where: { id: batchId }, data: { status: "ARCHIVED", archiveReason: reason.trim().slice(0, 500) } });
  await recordAudit(tx, { ...auditBase(actor), action: "import.archive", entity: "import_batch", entityId: batchId, after: { reason } });
}

export async function listBatches(tx: Tx, orgId: string) {
  return tx.importBatch.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: "desc" }, include: { source: { select: { name: true, kind: true } } }, take: 200 });
}

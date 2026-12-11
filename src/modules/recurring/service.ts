import "server-only";
import { createHash } from "node:crypto";
import type { Tx } from "@/server/db";
import { AppError } from "@/server/authz/errors";
import { recordAudit } from "@/server/audit/service";
import { isPermission } from "@/server/authz/permissions";
import { toYmd, type Actor } from "@/modules/ledger/service";
import { buildIntent, createDraft } from "@/modules/vouchers/service";
import { followingOccurrence, nextOccurrence, type Schedule } from "./schedule";
import { recurringPayloadSchema, type RecurringTemplateInput } from "./schemas";

/**
 * Recurring draft entries (P2-M7). A template turns each due date into one **draft** entry, prepared in the name of
 * the person who set the template up. Drafts follow the normal path afterwards (edit, send for approval, record);
 * nothing here approves or records anything. Each date is generated at most once (unique occurrence row + a
 * deterministic entry key), whatever the number of workers, retries or restarts.
 */

/** Most past dates one run will catch up for a template (a safety limit, e.g. after a long worker outage). */
export const MAX_CATCH_UP = 31;

const auditBase = (a: Actor) => ({ orgId: a.orgId, actorUserId: a.userId, ip: a.ip, userAgent: a.userAgent, requestId: a.requestId });
const day = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);

type TemplateRow = { frequency: "MONTHLY" | "WEEKLY"; dayOfMonth: number | null; weekday: number | null; startDate: Date; endDate: Date | null };
const scheduleOf = (t: TemplateRow): Schedule => ({
  frequency: t.frequency, dayOfMonth: t.dayOfMonth, weekday: t.weekday, startDate: toYmd(t.startDate), endDate: t.endDate ? toYmd(t.endDate) : null,
});

/** Deterministic entry key for a template date: a second attempt finds the same draft instead of making another. */
export function occurrenceKey(templateId: string, date: string): string {
  const h = createHash("sha256").update(`recurring:${templateId}:${date}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h.slice(16, 18), 16) & 0x3f) | 0x80).toString(16)}${h.slice(18, 20)}-${h.slice(20, 32)}`;
}

/** Whether the person can still prepare this entry: active member with voucher.create and access to the site. */
async function preparerCheck(tx: Tx, orgId: string, userId: string, siteId: string | null): Promise<{ ok: true; allSites: boolean; membershipId: string } | { ok: false; reason: string }> {
  const m = await tx.membership.findUnique({
    where: { organizationId_userId: { organizationId: orgId, userId } },
    include: { roles: { include: { role: { include: { permissions: true } } } }, sites: { select: { siteId: true } } },
  });
  if (!m || !m.isActive) return { ok: false, reason: "recurring_preparer_inactive" };
  const perms = new Set(m.roles.flatMap(({ role }) => role.permissions.map((p) => p.permission)).filter(isPermission));
  if (!perms.has("voucher.create")) return { ok: false, reason: "recurring_preparer_inactive" };
  if (siteId && !m.allSites && !m.sites.some((s) => s.siteId === siteId)) return { ok: false, reason: "recurring_site_access" };
  return { ok: true, allSites: m.allSites, membershipId: m.id };
}

async function validatePayload(tx: Tx, orgId: string, input: RecurringTemplateInput, allSites: boolean) {
  // The same checks as a real entry on the start date (accounts, category, site, party), without saving anything.
  await buildIntent(tx, orgId, input.intent, { ...input.payload, voucherDate: input.startDate }, { allSites });
}

function scheduleFields(input: RecurringTemplateInput) {
  return {
    frequency: input.frequency, dayOfMonth: input.frequency === "MONTHLY" ? input.dayOfMonth : null, weekday: input.frequency === "WEEKLY" ? input.weekday : null,
    startDate: day(input.startDate), endDate: input.endDate ? day(input.endDate) : null,
  };
}

export async function saveRecurringTemplate(tx: Tx, actor: Actor, input: RecurringTemplateInput, opts: { allSites: boolean; today: string }) {
  const payload = recurringPayloadSchema.parse(input.payload);
  await validatePayload(tx, actor.orgId, { ...input, payload }, opts.allSites);
  const sched = scheduleFields(input);
  const schedule: Schedule = { ...input, endDate: input.endDate ?? null, dayOfMonth: sched.dayOfMonth, weekday: sched.weekday };
  // Never back-fills before today: the first draft is for the first scheduled date from today (or the start date).
  const next = nextOccurrence(schedule, opts.today);
  const data = { name: input.name, intent: input.intent, payload, siteId: payload.siteId, ...sched, nextRunDate: next ? day(next) : null };
  if (!input.id) {
    const t = await tx.recurringTemplate.create({ data: { organizationId: actor.orgId, createdById: actor.userId, status: next ? "ACTIVE" : "ENDED", ...data } });
    await recordAudit(tx, { ...auditBase(actor), action: "recurring.create", entity: "recurring_template", entityId: t.id, after: { name: t.name, intent: t.intent, amount: payload.amount, frequency: t.frequency, next } });
    return t;
  }
  const old = await tx.recurringTemplate.findFirst({ where: { id: input.id, organizationId: actor.orgId } });
  if (!old) throw new AppError("NOT_FOUND");
  if (old.version !== input.version) throw new AppError("CONFLICT");
  if (old.status === "ENDED") throw new AppError("CONFLICT", "recurring_ended");
  // Only the preparer changes the amounts and accounts of drafts made in their name.
  if (old.createdById !== actor.userId) throw new AppError("FORBIDDEN", "recurring_not_preparer");
  const t = await tx.recurringTemplate.update({
    where: { id: old.id }, data: { ...data, status: old.status === "PAUSED" ? "PAUSED" : next ? "ACTIVE" : "ENDED", version: { increment: 1 } },
  });
  await recordAudit(tx, {
    ...auditBase(actor), action: "recurring.update", entity: "recurring_template", entityId: t.id,
    before: { payload: old.payload, frequency: old.frequency }, after: { payload, frequency: t.frequency, next },
  });
  return t;
}

/** Pause, resume or end a template. */
export async function setRecurringStatus(tx: Tx, actor: Actor, input: { id: string; version: number; status: "ACTIVE" | "PAUSED" | "ENDED" }, today: string) {
  const old = await tx.recurringTemplate.findFirst({ where: { id: input.id, organizationId: actor.orgId } });
  if (!old) throw new AppError("NOT_FOUND");
  if (old.version !== input.version) throw new AppError("CONFLICT");
  if (old.status === "ENDED") throw new AppError("CONFLICT", "recurring_ended");
  let nextRunDate = old.nextRunDate;
  let status = input.status;
  if (input.status === "ACTIVE") {
    // Resume from today: dates missed while paused are not made; a later date already planned is kept.
    const planned = old.nextRunDate ? toYmd(old.nextRunDate) : null;
    const next = nextOccurrence(scheduleOf(old), planned && planned > today ? planned : today);
    nextRunDate = next ? day(next) : null;
    if (!next) status = "ENDED";
  }
  if (input.status === "ENDED") nextRunDate = null;
  await tx.recurringTemplate.update({ where: { id: old.id }, data: { status, nextRunDate, version: { increment: 1 } } });
  const action = status === "ACTIVE" ? "recurring.resume" : status === "PAUSED" ? "recurring.pause" : "recurring.end";
  await recordAudit(tx, { ...auditBase(actor), action, entity: "recurring_template", entityId: old.id, after: { next: nextRunDate ? toYmd(nextRunDate) : null } });
}

export type GenerateResult = { created: number; failed: number; skipped: number };

/**
 * Turns every due date of one template (up to `today`) into a draft. Runs in the template's organization context.
 * The template row is locked, each date has a unique occurrence row, and the draft has a deterministic key, so
 * concurrent or repeated runs create each draft once. A date that cannot be made (e.g. the category was switched off)
 * is recorded as FAILED with the reason, and nothing is created for it.
 */
export async function generateDueDrafts(tx: Tx, orgId: string, templateId: string, today: string, meta: { requestId: string }): Promise<GenerateResult> {
  const out: GenerateResult = { created: 0, failed: 0, skipped: 0 };
  await tx.$queryRaw`SELECT id FROM recurring_template WHERE organization_id = ${orgId}::uuid AND id = ${templateId}::uuid FOR UPDATE`;
  const t = await tx.recurringTemplate.findFirst({ where: { id: templateId, organizationId: orgId } });
  if (!t || t.status !== "ACTIVE" || !t.nextRunDate || toYmd(t.nextRunDate) > today) return out;
  const actor: Actor = { orgId, userId: t.createdById, ip: null, userAgent: "siteledger-worker", requestId: meta.requestId };
  const schedule = scheduleOf(t);
  const payload = recurringPayloadSchema.safeParse(t.payload);
  const who = await preparerCheck(tx, orgId, t.createdById, t.siteId);

  let date: string | null = toYmd(t.nextRunDate);
  let n = 0;
  while (date && date <= today && n < MAX_CATCH_UP) {
    n++;
    const seen = await tx.recurringOccurrence.findUnique({ where: { templateId_occurrenceDate: { templateId: t.id, occurrenceDate: day(date) } } });
    if (seen) {
      out.skipped++;
    } else {
      let voucherId: string | null = null;
      let error: string | null = !payload.success ? "recurring_payload_invalid" : !who.ok ? who.reason : null;
      if (!error && payload.success && who.ok) {
        try {
          const v = await createDraft(tx, actor, {
            intent: t.intent, payload: { ...payload.data, voucherDate: date }, clientKey: occurrenceKey(t.id, date), allSites: who.allSites, membershipId: who.membershipId, recurringTemplateId: t.id,
          });
          voucherId = v.id;
        } catch (e) {
          // Validation problems (no writes happened yet) are recorded; anything else aborts the run for a retry.
          if (!(e instanceof AppError) || (e.code !== "VALIDATION" && e.code !== "CONFLICT" && e.code !== "NOT_FOUND")) throw e;
          error = e.messageKey;
        }
      }
      await tx.recurringOccurrence.create({
        data: { organizationId: orgId, templateId: t.id, occurrenceDate: day(date), voucherId, status: voucherId ? "CREATED" : "FAILED", error },
      });
      await recordAudit(tx, {
        ...auditBase(actor), action: voucherId ? "recurring.generate" : "recurring.generate_failed", entity: "recurring_template", entityId: t.id,
        after: { date, voucherId, error },
      });
      if (voucherId) out.created++;
      else out.failed++;
    }
    date = followingOccurrence(schedule, date);
  }
  await tx.recurringTemplate.update({
    where: { id: t.id }, data: { nextRunDate: date ? day(date) : null, ...(date ? {} : { status: "ENDED" as const }) },
  });
  return out;
}

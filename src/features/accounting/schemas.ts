import { z } from "zod";
import { INTENT_KEYS } from "@/modules/vouchers/intents";
import { ACCOUNT_GROUP_KEYS } from "@/modules/coa/groups";
import { ymdString } from "@/modules/ledger/validation";

/**
 * Shared (client + server) schemas for Phase 1 accounting screens. Intent payloads are validated again on the server
 * by the voucher service (`intentPayloads`), which also checks which accounts each intent may use.
 */

const reason = z.string().trim().min(3, "ledger_reason_required").max(500);
const optionalText = (max: number) => z.string().trim().max(max).nullish().or(z.literal("")).transform((v) => v || null);

export const entrySaveSchema = z.object({
  intent: z.enum(INTENT_KEYS),
  payload: z.record(z.string(), z.unknown()),
  /** Generated once per form: a repeated submit returns the same entry. */
  clientKey: z.uuid(),
  /** false = keep as draft; true = finish now (send for approval or record, per the approval policy). */
  finish: z.boolean(),
});

/** Quick entry v2: daily money entries only; a possible duplicate is shown to the user unless they confirm it. */
export const quickEntrySchema = z.object({
  intent: z.enum(["MONEY_IN", "MONEY_OUT", "TRANSFER"]),
  payload: z.record(z.string(), z.unknown()),
  clientKey: z.uuid(),
  finish: z.boolean(),
  confirmDuplicate: z.boolean(),
  /** Bill/receipt photos uploaded first (photo-first entry); linked to the new entry in the same transaction. */
  attachmentIds: z.array(z.uuid()).max(20).default([]),
});

export const entryUpdateSchema = z.object({
  id: z.uuid(),
  version: z.number().int().min(1),
  payload: z.record(z.string(), z.unknown()),
  finish: z.boolean(),
});

export const entryIdSchema = z.object({ id: z.uuid() });
export const entryReasonSchema = z.object({ id: z.uuid(), reason });
export const entryReverseSchema = z.object({ id: z.uuid(), reason, reversalDate: ymdString });

export const accountSchema = z.object({
  id: z.uuid().nullish(),
  code: z.string().trim().regex(/^[A-Za-z0-9-]{1,20}$/u, "coa_code_format"),
  name: z.string().trim().min(2, "errors.required").max(120),
  nameGu: optionalText(120),
  groupKey: z.enum(ACCOUNT_GROUP_KEYS),
  parentId: z.uuid().nullish().or(z.literal("")).transform((v) => v || null),
  description: optionalText(500),
  isGroup: z.boolean(),
});
export type AccountFormValues = z.input<typeof accountSchema>;

export const accountStatusSchema = z.object({ id: z.uuid(), active: z.boolean() });

export const periodLockSchema = z.object({ periodId: z.uuid() });
export const periodReopenSchema = z.object({ periodId: z.uuid(), reason });

export const IMPORT_KINDS = ["OPENING_BALANCES", "HISTORICAL_TRANSACTIONS"] as const;
export const MANUAL_EXTRACTIONS = ["MANUAL_ENTRY", "HUMAN_TRANSCRIPTION", "AI_EXTRACTED"] as const;

export const manualStageSchema = z.object({
  sourceId: z.uuid(),
  kind: z.enum(IMPORT_KINDS),
  extraction: z.enum(MANUAL_EXTRACTIONS),
  label: z.string().trim().min(2, "errors.required").max(120),
  asOfDate: ymdString.nullish().or(z.literal("")).transform((v) => v || null),
  rows: z.array(z.record(z.string(), z.string().max(500))).min(1, "import_file_empty").max(500),
});

export const remapSchema = z.object({ id: z.uuid(), mapping: z.record(z.string(), z.number().int().min(0).max(200).nullable()) });
export const batchIdSchema = z.object({ id: z.uuid() });
export const approveImportSchema = z.object({ id: z.uuid(), acknowledgePossibleDuplicates: z.boolean() });
export const archiveImportSchema = z.object({ id: z.uuid(), reason });

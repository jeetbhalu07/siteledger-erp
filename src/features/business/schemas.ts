import { z } from "zod";
import { LEGAL_STRUCTURES } from "@/modules/setup/schemas";
import { GSTIN_PATTERN } from "@/modules/setup/policy-registry";

export { profileSchema, ownerSchema, ownerIdSchema } from "@/modules/setup/schemas";

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u, "errors.required");

export const structureSchema = z.object({ legalStructure: z.enum(LEGAL_STRUCTURES) });
export const ownerActiveSchema = z.object({ id: z.uuid(), active: z.boolean() });

export const gstSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("UNDECIDED") }),
  z.object({ status: z.literal("NONE") }),
  z.object({
    status: z.enum(["REGULAR", "COMPOSITION"]),
    gstin: z.string().trim().toUpperCase().regex(GSTIN_PATTERN, "setup_gstin_format"),
  }),
]);
export type GstInput = z.input<typeof gstSchema>;

export const fyMonthSchema = z.object({ month: z.coerce.number().int().min(1).max(12) });
export const fyCreateSchema = z.object({ startYear: z.coerce.number().int().min(2000).max(2100) });

export const moneyAccountSchema = z.object({
  kind: z.enum(["CASH", "BANK"]),
  name: z.string().trim().min(2, "errors.required").max(120),
  nameGu: z.string().trim().max(120).nullish().transform((v) => v || null),
  bankName: z.string().trim().max(120).nullish().transform((v) => v || null),
  branch: z.string().trim().max(120).nullish().transform((v) => v || null),
  bankKind: z.enum(["SAVINGS", "CURRENT", "OVERDRAFT", "CASH_CREDIT", "OTHER"]).default("CURRENT"),
  accountLast4: z.string().trim().regex(/^\d{4}$/u, "cashbank_last4").nullish().or(z.literal("")).transform((v) => v || null),
  ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/u, "cashbank_ifsc").nullish().or(z.literal("")).transform((v) => v || null),
}).refine((v) => v.kind === "CASH" || !!v.bankName, { message: "errors.required", path: ["bankName"] });
export type MoneyAccountInput = z.input<typeof moneyAccountSchema>;

export const provisionSchema = z.object({ includeOptional: z.array(z.string().max(40)).max(40).default([]) });

export const chartApprovalSchema = z.object({
  approvedByName: z.string().trim().min(3, "errors.required").max(120),
  approvedOn: ymd,
  reference: z.string().trim().max(200).nullish().transform((v) => v || undefined),
});
export type ChartApprovalInput = z.input<typeof chartApprovalSchema>;

export const sourceSchema = z.object({
  kind: z.enum(["EXCEL", "CSV", "GOOGLE_SHEETS_EXPORT", "TALLY_EXPORT", "OTHER_SOFTWARE_EXPORT", "HANDWRITTEN_TRANSCRIBED", "WHATSAPP", "BANK_STATEMENT", "RECEIPTS_INVOICES", "MANUAL_ENTRY"]),
  name: z.string().trim().min(2, "errors.required").max(120),
  description: z.string().trim().max(500).nullish().transform((v) => v || null),
  coversFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u).nullish().or(z.literal("")).transform((v) => v || null),
  coversTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u).nullish().or(z.literal("")).transform((v) => v || null),
  custodian: z.string().trim().max(120).nullish().transform((v) => v || null),
});
export type SourceInput = z.input<typeof sourceSchema>;

export const emptySchema = z.object({});

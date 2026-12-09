import { z } from "zod";

const opt = (max: number) => z.string().trim().max(max).optional().transform((v) => (v ? v : null));

export const LEGAL_STRUCTURES = ["UNDECIDED", "PROPRIETORSHIP", "PARTNERSHIP", "LLP", "PRIVATE_LIMITED"] as const;
export const OWNER_ROLES = ["TO_BE_CONFIRMED", "PROPRIETOR", "PARTNER", "DESIGNATED_PARTNER", "DIRECTOR", "SHAREHOLDER", "OTHER"] as const;
export const AUTHORITY_LEVELS = ["NONE", "JOINT", "SOLE"] as const;

export const profileSchema = z.object({
  legalName: z.string().trim().min(2, "errors.required").max(200),
  tradeName: opt(200),
  pan: z.string().trim().toUpperCase().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/u, "setup_pan_format").optional().or(z.literal("")).transform((v) => (v ? v : null)),
  registrationNo: opt(50),
  addressLine1: opt(200),
  addressLine2: opt(200),
  city: opt(80),
  district: opt(80),
  state: opt(80),
  pincode: z.string().trim().regex(/^[1-9][0-9]{5}$/u, "setup_pincode_format").optional().or(z.literal("")).transform((v) => (v ? v : null)),
  phone: z.string().trim().regex(/^[6-9][0-9]{9}$/u, "errors.invalidPhone").optional().or(z.literal("")).transform((v) => (v ? v : null)),
  email: z.email("errors.invalidEmail").optional().or(z.literal("")).transform((v) => (v ? v : null)),
});
export type ProfileInput = z.input<typeof profileSchema>;

export const legalStructureSchema = z.object({ legalStructure: z.enum(LEGAL_STRUCTURES) });

/** Percentages: decimal strings with up to 4 places, 0–100. Each is independent; none is derived from another. */
const pct = z.string().trim().regex(/^\d{1,3}(\.\d{1,4})?$/u, "setup_share_format").optional().or(z.literal("")).transform((v) => (v ? v : null));
const ymdOpt = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u).optional().or(z.literal("")).transform((v) => (v ? v : null));

export const ownerSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(2, "errors.required").max(120),
  nameGu: opt(120),
  role: z.enum(OWNER_ROLES),
  phone: z.string().trim().regex(/^[6-9][0-9]{9}$/u, "errors.invalidPhone").optional().or(z.literal("")).transform((v) => (v ? v : null)),
  email: z.email("errors.invalidEmail").optional().or(z.literal("")).transform((v) => (v ? v : null)),
  address: opt(300),
  effectiveFrom: ymdOpt,
  effectiveTo: ymdOpt,
  ownershipPct: pct,
  profitSharePct: pct,
  lossSharePct: pct,
  agreedCapital: z.string().trim().regex(/^\d{1,16}(\.\d{1,2})?$/u, "ledger_amount_format").optional().or(z.literal("")).transform((v) => (v ? v : null)),
  managementAuthority: z.enum(AUTHORITY_LEVELS).default("NONE"),
  financialAuthority: z.enum(AUTHORITY_LEVELS).default("NONE"),
  linkedUserId: z.uuid().optional().or(z.literal("")).transform((v) => (v ? v : null)),
  notes: opt(500),
}).refine((v) => !v.effectiveFrom || !v.effectiveTo || v.effectiveTo >= v.effectiveFrom, { message: "setup_dates_order", path: ["effectiveTo"] });
export type OwnerInput = z.input<typeof ownerSchema>;

export const ownerIdSchema = z.object({ id: z.uuid() });

export const policySchema = z.object({
  key: z.string(),
  value: z.unknown(),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u),
  reason: z.string().trim().max(500).optional(),
});

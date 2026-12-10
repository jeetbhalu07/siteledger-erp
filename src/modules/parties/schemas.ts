import { z } from "zod";
import { GSTIN_PATTERN } from "@/modules/setup/policy-registry";

/** Kinds offered on Phase 2 screens. WORKER/EMPLOYEE/LENDER belong to later phases. */
export const PARTY_KINDS_PHASE2 = ["CLIENT", "SUPPLIER", "CONTRACTOR", "OTHER"] as const;
export type PartyKindPhase2 = (typeof PARTY_KINDS_PHASE2)[number];

const opt = (max: number) => z.string().trim().max(max).nullish().or(z.literal("")).transform((v) => (v ? v : null));
const phone = z.string().trim().regex(/^[6-9][0-9]{9}$/u, "errors.invalidPhone").nullish().or(z.literal("")).transform((v) => (v ? v : null));

/** Shared client/server party form. The server always re-validates. */
export const partySchema = z.object({
  name: z.string().trim().min(2, "errors.required").max(150),
  nameGu: opt(150),
  kinds: z.array(z.enum(PARTY_KINDS_PHASE2)).min(1, "party_kind_required").max(4),
  contactPerson: opt(120),
  phone,
  altPhone: phone,
  email: z.email("errors.invalidEmail").max(200).nullish().or(z.literal("")).transform((v) => (v ? v : null)),
  addressLine: opt(300),
  city: opt(80),
  state: opt(80),
  pincode: z.string().trim().regex(/^[1-9][0-9]{5}$/u, "party_pincode_format").nullish().or(z.literal("")).transform((v) => (v ? v : null)),
  gstin: z.string().trim().toUpperCase().regex(GSTIN_PATTERN, "setup_gstin_format").nullish().or(z.literal("")).transform((v) => (v ? v : null)),
  pan: z.string().trim().toUpperCase().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/u, "setup_pan_format").nullish().or(z.literal("")).transform((v) => (v ? v : null)),
  bankName: opt(120),
  bankAccountNo: z.string().trim().regex(/^[0-9]{6,20}$/u, "party_bank_account_format").nullish().or(z.literal("")).transform((v) => (v ? v : null)),
  bankIfsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/u, "cashbank_ifsc").nullish().or(z.literal("")).transform((v) => (v ? v : null)),
  notes: opt(1000),
  /** Set after the user has seen the "possible duplicate" warning and chosen to continue. */
  confirmDuplicate: z.boolean().default(false),
}).refine((v) => !v.bankAccountNo || !!v.bankIfsc, { message: "errors.required", path: ["bankIfsc"] });
export type PartyInput = z.input<typeof partySchema>;
export type PartyData = z.output<typeof partySchema>;

/** Lower-case letters, vowel signs and digits only (Gujarati letters and matras kept), for finding likely duplicates (FU-1). */
export function partyNameKey(name: string): string {
  return name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\b(m\/s|messrs|shri|shree|sri)\b\.?/gu, "")
    .replace(/[^\p{L}\p{M}\p{N}]/gu, "");
}

export function maskPan(pan: string): string {
  return `${pan.slice(0, 2)}XXXXX${pan.slice(7)}`;
}

export function maskAccount(no: string): string {
  return `XXXX${no.slice(-4)}`;
}

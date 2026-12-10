import { z } from "zod";
import { amountString, ymdString } from "@/modules/ledger/validation";

export const SITE_PROJECT_TYPES = ["RESIDENTIAL", "COMMERCIAL", "INDUSTRIAL", "INFRASTRUCTURE", "RENOVATION", "OTHER"] as const;
export const SITE_CONTRACT_TYPES = ["LUMP_SUM", "ITEM_RATE", "LABOUR_ONLY", "COST_PLUS", "OTHER"] as const;
export const MILESTONE_STATUSES = ["PLANNED", "IN_PROGRESS", "DONE", "CANCELLED"] as const;
export const CHANGE_ORDER_STATUSES = ["PROPOSED", "APPROVED_BY_CLIENT", "REJECTED"] as const;

const opt = (max: number) => z.string().trim().max(max).nullish().or(z.literal("")).transform((v) => (v ? v : null));
const optDate = ymdString.nullish().or(z.literal("")).transform((v) => (v ? v : null));
const optAmount = amountString.nullish().or(z.literal("")).transform((v) => (v ? v : null));
const pct = z.string().trim().regex(/^(100(\.0{1,2})?|[0-9]{1,2}(\.[0-9]{1,2})?)$/u, "site_pct_format");
const LAT = /^-?(90(\.0{1,6})?|[0-8]?[0-9](\.[0-9]{1,6})?)$/u;
const LNG = /^-?(180(\.0{1,6})?|(1[0-7][0-9]|[0-9]?[0-9])(\.[0-9]{1,6})?)$/u;
const coord = (re: RegExp) => z.string().trim().regex(re, "site_geo_format").nullish().or(z.literal("")).transform((v) => (v ? v : null));

/** Shared client/server site form. The code is the short unique identifier people use (e.g. S-001). */
export const siteSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9-]{0,19}$/u, "site_code_format"),
  name: z.string().trim().min(2, "errors.required").max(150),
  nameGu: opt(150),
  clientPartyId: z.uuid().nullish().or(z.literal("")).transform((v) => (v ? v : null)),
  projectType: z.enum(SITE_PROJECT_TYPES).nullish().or(z.literal("")).transform((v) => (v ? v : null)),
  contractType: z.enum(SITE_CONTRACT_TYPES).nullish().or(z.literal("")).transform((v) => (v ? v : null)),
  contractAmount: optAmount,
  contractDate: optDate,
  startDate: optDate,
  expectedEndDate: optDate,
  retentionPct: pct.nullish().or(z.literal("")).transform((v) => (v ? v : null)),
  addressLine: opt(300),
  city: opt(80),
  district: opt(80),
  state: opt(80),
  pincode: z.string().trim().regex(/^[1-9][0-9]{5}$/u, "party_pincode_format").nullish().or(z.literal("")).transform((v) => (v ? v : null)),
  latitude: coord(LAT),
  longitude: coord(LNG),
  contactName: opt(120),
  contactPhone: z.string().trim().regex(/^[6-9][0-9]{9}$/u, "errors.invalidPhone").nullish().or(z.literal("")).transform((v) => (v ? v : null)),
  supervisorMembershipId: z.uuid().nullish().or(z.literal("")).transform((v) => (v ? v : null)),
  notes: opt(2000),
}).refine((v) => !v.startDate || !v.expectedEndDate || v.expectedEndDate >= v.startDate, { message: "site_end_before_start", path: ["expectedEndDate"] })
  .refine((v) => (v.latitude == null) === (v.longitude == null), { message: "site_geo_pair", path: ["longitude"] });
export type SiteInput = z.input<typeof siteSchema>;
export type SiteData = z.output<typeof siteSchema>;

export const siteStatusSchema = z.object({
  id: z.uuid(),
  version: z.number().int().min(1),
  to: z.enum(["UPCOMING", "ACTIVE", "ON_HOLD", "COMPLETED"]),
  reason: opt(500),
  /** Actual completion date when moving to COMPLETED. */
  onDate: optDate,
});

export const progressSchema = z.object({ siteId: z.uuid(), asOf: ymdString, progressPct: pct, note: opt(500) });

export const milestoneSchema = z.object({
  id: z.uuid().nullish(),
  siteId: z.uuid(),
  title: z.string().trim().min(2, "errors.required").max(150),
  titleGu: opt(150),
  plannedDate: optDate,
  doneDate: optDate,
  status: z.enum(MILESTONE_STATUSES).default("PLANNED"),
  notes: opt(500),
}).refine((v) => v.status !== "DONE" || !!v.doneDate, { message: "errors.required", path: ["doneDate"] });

export const changeOrderSchema = z.object({
  siteId: z.uuid(),
  number: z.string().trim().min(1, "errors.required").max(30),
  description: z.string().trim().min(3, "errors.required").max(500),
  amount: amountString.refine((v) => !/^0+(\.0+)?$/u.test(v), "ledger_amount_positive"),
  /** Less work (a reduction) is recorded with this flag; the stored amount is then negative. */
  reduction: z.boolean().default(false),
});
export const changeOrderStatusSchema = z.object({ id: z.uuid(), status: z.enum(["APPROVED_BY_CLIENT", "REJECTED"]), decidedOn: ymdString });

export const SITE_FILE_KINDS = ["PHOTO", "DOCUMENT"] as const;
export const siteFileSchema = z.object({ siteId: z.uuid(), attachmentId: z.uuid(), kind: z.enum(SITE_FILE_KINDS) });

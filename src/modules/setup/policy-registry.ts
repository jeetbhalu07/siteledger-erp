import { z } from "zod";

/**
 * Organization policy registry (ADR-0009, ADR-0031). Every configurable decision has a key, a class and a schema.
 * - ORG_SETTING     facts about this organization (it states them; no default is assumed)
 * - OWNER_DECISION  business choices the owner makes (a suggestion may be shown, never applied silently)
 * - CA_POLICY       accounting policies that need the organization's Chartered Accountant
 * - OPERATIONAL     day-to-day preferences, reversible at any time
 * Infrastructure / deployment decisions (hosting, key custody, domain) are platform operations, not tenant policies,
 * and are deliberately absent here (docs/phase-1-decision-gate.md, C-7).
 */
export type PolicyClass = "ORG_SETTING" | "OWNER_DECISION" | "CA_POLICY" | "OPERATIONAL";
export type GateKey = "G1" | "G2" | "G3" | "G4" | "G6";

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u);
/** GSTIN: 2-digit state code + PAN + entity no + Z + checksum character. */
export const GSTIN_PATTERN = /^[0-3][0-9][A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/u;

export const POLICIES = {
  "fy.startMonth": {
    class: "ORG_SETTING", lockOnActivation: true, suggestion: 4,
    schema: z.number().int().min(1).max(12),
  },
  "tax.gst.registration": {
    class: "ORG_SETTING", gate: "G4", lockOnActivation: false, suggestion: undefined,
    schema: z.discriminatedUnion("status", [
      // Explicit "not decided yet": never read as registered or unregistered; keeps gate G4 closed.
      z.object({ status: z.literal("UNDECIDED") }),
      z.object({ status: z.literal("NONE") }),
      z.object({ status: z.enum(["REGULAR", "COMPOSITION"]), gstin: z.string().regex(GSTIN_PATTERN, "gstin_format"), stateCode: z.string().regex(/^[0-3][0-9]$/u) }),
    ]).refine((v) => v.status === "NONE" || v.status === "UNDECIDED" || v.gstin.slice(0, 2) === v.stateCode, { message: "gstin_state_mismatch" }),
  },
  "coa.templateApproval": {
    class: "CA_POLICY", gate: "G1", lockOnActivation: true, suggestion: undefined,
    schema: z.object({
      templateKey: z.string().min(1), templateVersion: z.string().min(1),
      approvedByName: z.string().trim().min(3).max(120), approvedOn: ymd, reference: z.string().trim().max(200).optional(),
    }),
  },
  "owner.paidExpenseTreatment": {
    class: "OWNER_DECISION", gate: "G3", lockOnActivation: false, suggestion: "PAYABLE",
    schema: z.enum(["PAYABLE", "CAPITAL"]),
  },
  "partner.capitalMode": {
    class: "CA_POLICY", lockOnActivation: false, suggestion: undefined,
    schema: z.enum(["FIXED", "FLUCTUATING"]),
  },
  "revenue.recognition": {
    class: "CA_POLICY", gate: "G2", lockOnActivation: false, suggestion: undefined,
    schema: z.object({ method: z.literal("INVOICE"), wipAccrual: z.boolean() }),
  },
  "migration.strategy": {
    class: "OWNER_DECISION", gate: "G6", lockOnActivation: false, suggestion: undefined,
    schema: z.object({
      strategy: z.enum(["FULL_HISTORY", "OPENING_AT_CUTOVER", "HYBRID"]), cutoverDate: ymd,
      sourceDescription: z.string().trim().min(3).max(500), approvedByName: z.string().trim().min(3).max(120),
    }),
  },
  "approval.vouchers": {
    class: "OPERATIONAL", lockOnActivation: false, suggestion: { required: false },
    schema: z.object({ required: z.boolean() }),
  },
  /** Budget warning levels (% of the approved budget spent). 80/100 are offered as a suggestion only; until the owner sets them, no warnings are shown. */
  "budget.warningThresholds": {
    class: "OWNER_DECISION", lockOnActivation: false, suggestion: { warnPct: 80, overPct: 100 },
    schema: z.object({ warnPct: z.number().int().min(1).max(1000), overPct: z.number().int().min(1).max(1000) })
      .refine((v) => v.warnPct <= v.overPct, { message: "budget_threshold_order" }),
  },
  /**
   * Supervisor cash accounts (ADR-0037, doc 15 #9). Safe default from doc 15 #9: on until the owner turns it off
   * (`custodyEnabled` reads a missing value as on). Turning it off stops new supervisor cash accounts; existing ones,
   * their balances and history stay.
   */
  "cash.custody": {
    class: "OWNER_DECISION", lockOnActivation: false, suggestion: { enabled: true },
    schema: z.object({ enabled: z.boolean() }),
  },
  "accounting.activation": {
    class: "OWNER_DECISION", lockOnActivation: true, suggestion: undefined,
    schema: z.object({ activatedOn: ymd, checklist: z.array(z.string()) }),
  },
} as const satisfies Record<string, { class: PolicyClass; schema: z.ZodType; lockOnActivation: boolean; suggestion: unknown; gate?: GateKey }>;

export type PolicyKey = keyof typeof POLICIES;
export type PolicyValue<K extends PolicyKey> = z.infer<(typeof POLICIES)[K]["schema"]>;
export const POLICY_KEYS = Object.keys(POLICIES) as PolicyKey[];

export function isPolicyKey(v: string): v is PolicyKey {
  return Object.hasOwn(POLICIES, v);
}

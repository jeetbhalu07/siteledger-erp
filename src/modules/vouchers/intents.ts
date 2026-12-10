import { z } from "zod";
import type { GateKey } from "@/modules/setup/policy-registry";
import { amountString, ymdString } from "@/modules/ledger/validation";

/**
 * Voucher intents: what the user means, in plain words. Each intent fixes the voucher type and whether it may touch
 * income/expense (affectsPnl) — never chosen by the user. Owner intents depend on decision gates (G1/G3) and the
 * legal structure; they stay disabled until those are recorded.
 */
/** A required choice (account, owner): the message key is shown under the field. */
const pick = () => z.uuid("errors.required");

const base = {
  voucherDate: ymdString,
  amount: amountString.refine((v) => !/^0+(\.0+)?$/u.test(v), "ledger_amount_positive"),
  narration: z.string().trim().max(500).optional().transform((v) => v || null),
  counterparty: z.string().trim().max(120).optional().transform((v) => v || null),
  referenceNo: z.string().trim().max(60).optional().transform((v) => v || null),
  siteId: z.uuid().nullish(),
};

export const PAYMENT_MODES = ["CASH", "BANK", "UPI", "CHEQUE", "OTHER"] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

/**
 * Quick entry v2 (ADR-0033/0034): a category instead of an account. The category decides the other account on the
 * server; the party, payment mode and the entry it repeats are details of the source document, never of the posting.
 */
const quick = {
  categoryId: z.uuid().nullish(),
  partyId: z.uuid().nullish(),
  paymentMode: z.enum(PAYMENT_MODES).nullish(),
  repeatOfId: z.uuid().nullish(),
};
const moneyMove = z.object({ ...base, ...quick, moneyAccountId: pick(), otherAccountId: z.uuid("errors.required").or(z.literal("")).nullish() })
  // Runs even when other fields are missing, so every missing choice comes back at once.
  .refine((v) => !!(v?.categoryId || v?.otherAccountId), {
    message: "errors.required",
    path: ["otherAccountId"],
    when: () => true,
  });

export const intentPayloads = {
  MONEY_IN: moneyMove,
  MONEY_OUT: moneyMove,
  TRANSFER: z.object({ ...base, fromAccountId: pick(), toAccountId: pick(), repeatOfId: z.uuid().nullish() }),
  OWNER_CAPITAL_IN: z.object({ ...base, ownerId: pick(), moneyAccountId: pick() }),
  OWNER_DRAWINGS: z.object({ ...base, ownerId: pick(), moneyAccountId: pick() }),
  OWNER_PAID_EXPENSE: z.object({ ...base, ownerId: pick(), expenseAccountId: pick() }),
  OWNER_REIMBURSE: z.object({ ...base, ownerId: pick(), moneyAccountId: pick() }),
  MANUAL_JOURNAL: z.object({
    voucherDate: ymdString,
    narration: z.string().trim().min(3, "ledger_reason_required").max(500),
    referenceNo: z.string().trim().max(60).optional().transform((v) => v || null),
    lines: z.array(z.object({
      accountId: pick(), debit: amountString.default("0"), credit: amountString.default("0"),
      siteId: z.uuid().nullish(), narration: z.string().trim().max(200).nullish(),
    })).min(2, "ledger_too_few_lines").max(100),
  }),
} as const;

export type IntentKey = keyof typeof intentPayloads;
export const INTENT_KEYS = Object.keys(intentPayloads) as IntentKey[];

export const INTENTS: Record<IntentKey, {
  voucherType: "RECEIPT" | "PAYMENT" | "CONTRA" | "JOURNAL";
  affectsPnl: boolean;
  advanced: boolean;
  gates: GateKey[];
  /** Legal structures where the intent does not apply (e.g. drawings for a company). */
  notFor?: readonly string[];
}> = {
  MONEY_IN: { voucherType: "RECEIPT", affectsPnl: true, advanced: false, gates: [] },
  MONEY_OUT: { voucherType: "PAYMENT", affectsPnl: true, advanced: false, gates: [] },
  TRANSFER: { voucherType: "CONTRA", affectsPnl: false, advanced: false, gates: [] },
  OWNER_CAPITAL_IN: { voucherType: "RECEIPT", affectsPnl: false, advanced: false, gates: ["G1"], notFor: ["PRIVATE_LIMITED"] },
  OWNER_DRAWINGS: { voucherType: "PAYMENT", affectsPnl: false, advanced: false, gates: ["G1"], notFor: ["PRIVATE_LIMITED"] },
  OWNER_PAID_EXPENSE: { voucherType: "JOURNAL", affectsPnl: true, advanced: false, gates: ["G1", "G3"] },
  /** Business pays back an owner for expenses they paid personally (only meaningful under the PAYABLE treatment). */
  OWNER_REIMBURSE: { voucherType: "PAYMENT", affectsPnl: false, advanced: false, gates: ["G1", "G3"] },
  MANUAL_JOURNAL: { voucherType: "JOURNAL", affectsPnl: true, advanced: true, gates: [] },
};

export function isIntentKey(v: string): v is IntentKey {
  return Object.hasOwn(INTENTS, v);
}

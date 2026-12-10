import { z } from "zod";
import { money, moneyString, type Money } from "@/lib/money";
import { isValidYmd } from "./fiscal";

/** Money on the wire: a decimal string with at most 2 places. Never a JS number. */
export const amountString = z.string().regex(/^\d{1,16}(\.\d{1,2})?$/u, "ledger_amount_format");

export const ymdString = z.string().refine(isValidYmd, "ledger_date_format");

export const journalLineInput = z.object({
  accountId: z.uuid(),
  debit: amountString.default("0"),
  credit: amountString.default("0"),
  siteId: z.uuid().nullish(),
  narration: z.string().trim().max(500).nullish(),
});
export type JournalLineInput = z.input<typeof journalLineInput>;

export const VOUCHER_TYPES = ["RECEIPT", "PAYMENT", "CONTRA", "JOURNAL", "OPENING", "REVERSAL"] as const;
export type VoucherTypeKey = (typeof VOUCHER_TYPES)[number];

export const postEntryInput = z.object({
  entryDate: ymdString,
  voucherType: z.enum(VOUCHER_TYPES).exclude(["REVERSAL"]),
  /** Posting intent, e.g. MANUAL_JOURNAL, MONEY_IN, MONEY_OUT, TRANSFER, OPENING_BALANCE. */
  intent: z.string().regex(/^[A-Z][A-Z0-9_]{2,63}$/u),
  /** Whether the entry may touch income/expense accounts (doc 08 §4 rule 5). */
  affectsPnl: z.boolean(),
  narration: z.string().trim().max(1000).nullish(),
  source: z.object({ type: z.string().min(1).max(64), id: z.string().min(1).max(128) }).nullish(),
  idempotencyKey: z.string().min(8).max(200),
  lines: z.array(journalLineInput).min(2, "ledger_too_few_lines").max(500),
  templateVersion: z.string().max(64).nullish(),
  approvedById: z.uuid().nullish(),
});
export type PostEntryInput = z.input<typeof postEntryInput>;

export type LineCheck =
  | { ok: true; total: Money }
  | { ok: false; code: "ledger_too_few_lines" | "ledger_line_one_side" | "ledger_unbalanced"; lineIndex?: number };

/** Pure balance rules, mirrored by the database's deferred check. */
export function checkLines(lines: { debit: string; credit: string }[]): LineCheck {
  if (lines.length < 2) return { ok: false, code: "ledger_too_few_lines" };
  let dr = money("0");
  let cr = money("0");
  for (const [i, l] of lines.entries()) {
    const d = money(l.debit);
    const c = money(l.credit);
    if (d.isNegative() || c.isNegative() || d.isZero() === c.isZero()) return { ok: false, code: "ledger_line_one_side", lineIndex: i };
    dr = dr.plus(d);
    cr = cr.plus(c);
  }
  if (!dr.equals(cr)) return { ok: false, code: "ledger_unbalanced" };
  return { ok: true, total: dr };
}

/** Running totals of entry lines while they are typed (form assistance; the server still runs checkLines). */
export function lineTotals(lines: { debit: string; credit: string }[]) {
  let dr = money("0");
  let cr = money("0");
  // Half-typed values ("12.", "abc") count as zero here; the server rejects them properly.
  const val = (v: string) => (/^\d+(\.\d{0,2})?$/u.test(v.trim()) ? money(v.trim()) : money("0"));
  for (const l of lines) {
    dr = dr.plus(val(l.debit ?? ""));
    cr = cr.plus(val(l.credit ?? ""));
  }
  return { totalDebit: moneyString(dr), totalCredit: moneyString(cr), difference: moneyString(dr.minus(cr).abs()), balanced: dr.equals(cr) && !dr.isZero() };
}

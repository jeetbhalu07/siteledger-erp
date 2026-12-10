import Decimal from "decimal.js";

/**
 * Money helpers. Money is always a Decimal (or a decimal string on the wire) —
 * never a JavaScript number. Rounding: HALF_UP to 2 places (paise).
 */
const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
export type Money = InstanceType<typeof D>;

const MONEY_PATTERN = /^-?\d{1,16}(\.\d{1,2})?$/u;

export function parseMoney(input: string): Money {
  const clean = input.replace(/[,\s₹]/gu, "");
  if (!MONEY_PATTERN.test(clean)) throw new Error(`Invalid money amount: ${input}`);
  return new D(clean);
}

export function money(value: string | Money): Money {
  return typeof value === "string" ? parseMoney(value) : new D(value).toDecimalPlaces(2);
}

export function roundMoney(value: Money): Money {
  return value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/** Indian digit grouping (12,34,56,789.00) computed on the decimal string — no float conversion. */
export function groupIndian(integerDigits: string): string {
  if (integerDigits.length <= 3) return integerDigits;
  const last3 = integerDigits.slice(-3);
  const rest = integerDigits.slice(0, -3);
  return `${rest.replace(/\B(?=(\d{2})+(?!\d))/gu, ",")},${last3}`;
}

const GUJARATI_DIGITS = ["૦", "૧", "૨", "૩", "૪", "૫", "૬", "૭", "૮", "૯"];

export function formatINR(
  value: string | Money,
  opts: { symbol?: boolean; decimals?: 0 | 2; gujaratiDigits?: boolean } = {},
): string {
  const { symbol = true, decimals = 2, gujaratiDigits = false } = opts;
  const amount = roundMoney(money(value)).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
  const negative = amount.isNegative() && !amount.isZero();
  const [intPart, fracPart] = amount.abs().toFixed(decimals).split(".");
  let text = groupIndian(intPart!) + (fracPart ? `.${fracPart}` : "");
  if (gujaratiDigits) text = text.replace(/\d/gu, (d) => GUJARATI_DIGITS[Number(d)]!);
  return `${negative ? "-" : ""}${symbol ? "₹" : ""}${text}`;
}

/** Canonical wire/DB form of an amount: rounded HALF_UP to paise, plain digits ("1234.50"). Not for display. */
export function moneyString(value: string | Money | { toString(): string }): string {
  const m = typeof value === "string" ? money(value) : money(value.toString());
  return roundMoney(m).toFixed(2);
}

/** Splits a signed balance (debit − credit) into its size and side, for display only. */
export function signedParts(value: string): { amount: string; side: "DR" | "CR" | "NIL" } {
  const m = money(value);
  if (m.isZero()) return { amount: "0.00", side: "NIL" };
  return { amount: roundMoney(m.abs()).toFixed(2), side: m.isNegative() ? "CR" : "DR" };
}

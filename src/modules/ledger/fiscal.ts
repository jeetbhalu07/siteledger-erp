/**
 * Financial-year and period date maths on business dates (YYYY-MM-DD, Asia/Kolkata).
 * Pure functions: the FY start month is organization configuration (proposal: April), never assumed here.
 */
const YMD = /^(\d{4})-(\d{2})-(\d{2})$/u;

export function parseYmd(ymd: string): { y: number; m: number; d: number } {
  const match = YMD.exec(ymd);
  if (!match) throw new Error(`Invalid date: ${ymd}`);
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) throw new Error(`Invalid date: ${ymd}`);
  return { y, m, d };
}

export function isValidYmd(ymd: string): boolean {
  try {
    parseYmd(ymd);
    return true;
  } catch {
    return false;
  }
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

const ymd = (y: number, m: number, d: number) =>
  `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** Adds whole months to (y, m). */
function addMonths(y: number, m: number, n: number): { y: number; m: number } {
  const idx = y * 12 + (m - 1) + n;
  return { y: Math.floor(idx / 12), m: (idx % 12) + 1 };
}

export type FiscalYearSpan = { label: string; start: string; end: string };

/** Label convention: "2026-27" for a year spanning two calendar years, "2026" for a January start. */
export function fiscalYearLabel(startYear: number, startMonth: number): string {
  return startMonth === 1 ? String(startYear) : `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`;
}

export function fiscalYearStarting(startYear: number, startMonth: number): FiscalYearSpan {
  assertStartMonth(startMonth);
  const last = addMonths(startYear, startMonth, 11);
  return {
    label: fiscalYearLabel(startYear, startMonth),
    start: ymd(startYear, startMonth, 1),
    end: ymd(last.y, last.m, daysInMonth(last.y, last.m)),
  };
}

/** The financial year that contains `date` for an organization whose year starts in `startMonth`. */
export function fiscalYearContaining(date: string, startMonth: number): FiscalYearSpan {
  assertStartMonth(startMonth);
  const { y, m } = parseYmd(date);
  return fiscalYearStarting(m >= startMonth ? y : y - 1, startMonth);
}

export type PeriodSpan = { periodNo: number; start: string; end: string };

/** Twelve monthly periods of the financial year starting on `fyStart` (must be the 1st of a month). */
export function monthlyPeriods(fyStart: string): PeriodSpan[] {
  const { y, m, d } = parseYmd(fyStart);
  if (d !== 1) throw new Error("A financial year must start on the first day of a month");
  return Array.from({ length: 12 }, (_, i) => {
    const p = addMonths(y, m, i);
    return { periodNo: i + 1, start: ymd(p.y, p.m, 1), end: ymd(p.y, p.m, daysInMonth(p.y, p.m)) };
  });
}

function assertStartMonth(startMonth: number) {
  if (!Number.isInteger(startMonth) || startMonth < 1 || startMonth > 12) throw new Error("FY start month must be 1–12");
}

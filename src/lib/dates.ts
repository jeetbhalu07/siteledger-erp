/** Business dates are in Asia/Kolkata; the Indian financial year runs April–March. */
export const BUSINESS_TIME_ZONE = "Asia/Kolkata";

/** Calendar date (YYYY-MM-DD) of an instant in India. */
export function istDateString(instant: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: BUSINESS_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(instant);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function parseYmd(ymd: string): { y: number; m: number; d: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(ymd);
  if (!match) throw new Error(`Invalid date: ${ymd}`);
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

/** Financial year containing the date, e.g. "2026-27" for 2026-04-01 … 2027-03-31. */
export function financialYearOf(ymd: string): { label: string; start: string; end: string; startYear: number } {
  const { y, m } = parseYmd(ymd);
  const startYear = m >= 4 ? y : y - 1;
  return {
    label: `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`,
    start: `${startYear}-04-01`,
    end: `${startYear + 1}-03-31`,
    startYear,
  };
}

/** Indian FY quarter: Q1 = Apr–Jun, Q2 = Jul–Sep, Q3 = Oct–Dec, Q4 = Jan–Mar. */
export function fyQuarterOf(ymd: string): 1 | 2 | 3 | 4 {
  const { m } = parseYmd(ymd);
  return (Math.floor(((m + 8) % 12) / 3) + 1) as 1 | 2 | 3 | 4;
}

/** dd-MM-yyyy display for a YYYY-MM-DD business date. */
export function formatBusinessDate(ymd: string): string {
  const { y, m, d } = parseYmd(ymd);
  return `${String(d).padStart(2, "0")}-${String(m).padStart(2, "0")}-${y}`;
}

const TIME_FMT = new Intl.DateTimeFormat("en-GB", {
  timeZone: BUSINESS_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** dd-MM-yyyy HH:mm in IST for an event timestamp. */
export function formatDateTime(instant: Date | string): string {
  const d = typeof instant === "string" ? new Date(instant) : instant;
  return `${formatBusinessDate(istDateString(d))} ${TIME_FMT.format(d)}`;
}

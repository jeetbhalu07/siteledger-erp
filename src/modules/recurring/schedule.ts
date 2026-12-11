/**
 * Recurring schedule maths (P2-M7). Dates are business dates (yyyy-MM-dd, Asia/Kolkata calendar), handled as UTC
 * midnights so no time zone can shift them.
 */
export type Schedule = { frequency: "MONTHLY" | "WEEKLY"; dayOfMonth: number | null; weekday: number | null; startDate: string; endDate: string | null };

const d = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
const ymd = (x: Date) => x.toISOString().slice(0, 10);

export function addDays(date: string, n: number): string {
  const x = d(date);
  x.setUTCDate(x.getUTCDate() + n);
  return ymd(x);
}

function daysInMonth(year: number, month0: number) {
  return new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
}

/** The scheduled date in a given month: the chosen day, or the month's last day when the month is shorter. */
function monthlyDate(year: number, month0: number, day: number): string {
  return ymd(new Date(Date.UTC(year, month0, Math.min(day, daysInMonth(year, month0)))));
}

/** The first scheduled date on or after `from` (and on or after the start date), or null after the end date. */
export function nextOccurrence(s: Schedule, from: string): string | null {
  const start = from < s.startDate ? s.startDate : from;
  let next: string;
  if (s.frequency === "WEEKLY") {
    const wd = d(start).getUTCDay();
    next = addDays(start, ((s.weekday ?? 0) - wd + 7) % 7);
  } else {
    const x = d(start);
    const day = s.dayOfMonth ?? 1;
    next = monthlyDate(x.getUTCFullYear(), x.getUTCMonth(), day);
    if (next < start) next = monthlyDate(x.getUTCFullYear(), x.getUTCMonth() + 1, day);
  }
  return s.endDate && next > s.endDate ? null : next;
}

/** The scheduled date after `date`. */
export function followingOccurrence(s: Schedule, date: string): string | null {
  return nextOccurrence(s, addDays(date, 1));
}

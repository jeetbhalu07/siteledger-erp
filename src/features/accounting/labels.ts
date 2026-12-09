/** Status → badge tone for entries (shared by list and detail). */
export const ENTRY_TONE = {
  DRAFT: "neutral", PENDING_APPROVAL: "warning", APPROVED: "warning", POSTED: "success", REVERSED: "danger", CANCELLED: "neutral",
} as const satisfies Record<string, "neutral" | "warning" | "success" | "danger">;

export const ENTRY_INTENT_FILTERS = ["MONEY_IN", "MONEY_OUT", "TRANSFER", "OWNER_CAPITAL_IN", "OWNER_DRAWINGS", "OWNER_PAID_EXPENSE", "OWNER_REIMBURSE", "MANUAL_JOURNAL", "OPENING_BALANCE"] as const;

/** Month label (e.g. "April 2026") from a period's first day, in the user's language. */
export function monthLabel(startYmd: string, locale: string) {
  const d = new Date(`${startYmd}T00:00:00Z`);
  return new Intl.DateTimeFormat(locale === "gu" ? "gu-IN" : "en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(d);
}

/** Import batch status → badge tone. */
export const BATCH_TONE = {
  STAGED: "neutral", VALIDATED: "warning", APPROVED: "success", COMMITTED: "success", CANCELLED: "neutral", ARCHIVED: "neutral",
} as const satisfies Record<string, "neutral" | "warning" | "success" | "danger">;

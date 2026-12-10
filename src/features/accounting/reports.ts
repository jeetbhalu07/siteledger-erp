/** Phase 1 reports. "advanced" reports use accounting terms and appear only in the advanced view. */
export const REPORTS = [
  { key: "cash-book", msg: "cash_book", advanced: false, range: true },
  { key: "bank-book", msg: "bank_book", advanced: false, range: true },
  { key: "register", msg: "register", advanced: false, range: true },
  { key: "periods", msg: "periods", advanced: false, range: false },
  { key: "trial-balance", msg: "trial_balance", advanced: true, range: false },
  { key: "general-ledger", msg: "general_ledger", advanced: true, range: true },
  { key: "journal", msg: "journal", advanced: true, range: true },
  { key: "opening", msg: "opening", advanced: true, range: false },
] as const;

export type ReportKey = (typeof REPORTS)[number]["key"];
export const isReportKey = (v: string): v is ReportKey => REPORTS.some((r) => r.key === v);

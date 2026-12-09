import { createHash } from "node:crypto";

/** Fields of each import kind, with header aliases (en + gu) used for automatic column mapping. */
export const IMPORT_FIELDS = {
  OPENING_BALANCES: [
    { key: "account_code", required: true, aliases: ["account code", "code", "ખાતા કોડ", "કોડ"] },
    { key: "debit", required: false, aliases: ["debit", "dr", "amount dr"] },
    { key: "credit", required: false, aliases: ["credit", "cr", "amount cr"] },
    { key: "site_code", required: false, aliases: ["site", "site code", "સાઇટ"] },
    { key: "narration", required: false, aliases: ["narration", "note", "remarks", "વિગત"] },
  ],
  HISTORICAL_TRANSACTIONS: [
    { key: "date", required: true, aliases: ["date", "તારીખ"] },
    { key: "reference", required: true, aliases: ["voucher no", "voucher", "reference", "ref", "નંબર"] },
    { key: "account_code", required: true, aliases: ["account code", "code", "ખાતા કોડ"] },
    { key: "debit", required: false, aliases: ["debit", "dr", "amount dr"] },
    { key: "credit", required: false, aliases: ["credit", "cr", "amount cr"] },
    { key: "site_code", required: false, aliases: ["site", "site code", "સાઇટ"] },
    { key: "narration", required: false, aliases: ["narration", "note", "remarks", "વિગત"] },
  ],
} as const;

export type ImportKindKey = keyof typeof IMPORT_FIELDS;
export type Mapping = Record<string, number | null>;

/** CSV template text (header + one clearly fake example row the user must delete). */
export function templateCsv(kind: ImportKindKey): string {
  const header = IMPORT_FIELDS[kind].map((f) => f.key).join(",");
  const example = kind === "OPENING_BALANCES" ? "EXAMPLE-DELETE-ME,0.00,0.00,," : "2026-04-01,EXAMPLE-DELETE-ME,EXAMPLE,0.00,0.00,,";
  return `${header}\r\n${example}\r\n`;
}

export function autoMapping(kind: ImportKindKey, header: string[]): Mapping {
  const norm = header.map((h) => h.trim().toLowerCase().replace(/[_\s]+/gu, " "));
  const out: Mapping = {};
  for (const f of IMPORT_FIELDS[kind]) {
    const names = [f.key.replace(/_/gu, " "), ...f.aliases];
    const idx = norm.findIndex((h) => names.includes(h));
    out[f.key] = idx >= 0 ? idx : null;
  }
  return out;
}

/** Amount cell → canonical string, or null if empty. Accepts Indian grouping and ₹; rejects negatives and >2 decimals. */
export function normalizeAmount(cell: string | undefined): { ok: true; value: string | null } | { ok: false } {
  const c = (cell ?? "").replace(/[₹,\s]/gu, "");
  if (c === "" || /^0+(\.0+)?$/u.test(c)) return { ok: true, value: null };
  if (!/^\d{1,16}(\.\d{1,2})?$/u.test(c)) return { ok: false };
  const [i, f = ""] = c.split(".");
  return { ok: true, value: `${BigInt(i!).toString()}.${f.padEnd(2, "0")}` };
}

/** dd-mm-yyyy, dd/mm/yyyy or yyyy-mm-dd → yyyy-mm-dd. Excel serial dates are rejected (ask for text dates). */
export function normalizeDate(cell: string | undefined): string | null {
  const c = (cell ?? "").trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(c);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/u.exec(c);
  if (m) return `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  return null;
}

export function fingerprint(kind: ImportKindKey, fields: Record<string, string | null>): string {
  const keys = IMPORT_FIELDS[kind].map((f) => f.key).filter((k) => k !== "narration");
  return createHash("sha256").update(JSON.stringify([kind, ...keys.map((k) => (fields[k] ?? "").toUpperCase())])).digest("hex");
}

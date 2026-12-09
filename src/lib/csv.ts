/**
 * CSV writing for exports. Cells that a spreadsheet would treat as a formula (=, +, -, @, tab, carriage return) are
 * prefixed with an apostrophe (OWASP "CSV injection"), except plain numbers such as -12.50. A UTF-8 BOM lets Excel
 * read Gujarati text correctly.
 */
const FORMULA_START = /^[=+\-@\t\r]/u;
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/u;

export function csvCell(value: string | number | boolean | null | undefined): string {
  let s = value == null ? "" : String(value);
  if (FORMULA_START.test(s) && !PLAIN_NUMBER.test(s)) s = `'${s}`;
  return /[",\r\n]/u.test(s) ? `"${s.replace(/"/gu, '""')}"` : s;
}

export function toCsv(rows: (string | number | boolean | null | undefined)[][]): string {
  return `﻿${rows.map((r) => r.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

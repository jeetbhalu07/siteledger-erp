import { strFromU8, unzipSync } from "fflate";

/** RFC 4180 CSV → rows of strings. Handles quotes, escaped quotes, CRLF/LF and a UTF-8 BOM. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.startsWith("﻿") ? text.slice(1) : text;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && field === "") quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += ch;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

const MAX_XML_BYTES = 20 * 1024 * 1024;

function decodeXml(s: string) {
  return s.replace(/&lt;/gu, "<").replace(/&gt;/gu, ">").replace(/&quot;/gu, '"').replace(/&apos;/gu, "'")
    .replace(/&#(\d+);/gu, (_, n: string) => String.fromCodePoint(Number(n))).replace(/&amp;/gu, "&");
}

function colIndex(ref: string) {
  const letters = /^[A-Z]+/u.exec(ref)?.[0] ?? "A";
  let n = 0;
  for (const c of letters) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

/**
 * Reads the first worksheet of an .xlsx file into rows of strings (values only; formulas use their cached value).
 * Only the two XML parts needed are extracted, each capped in size (zip-bomb guard). No macros or external links are read.
 */
export function readXlsx(bytes: Uint8Array): string[][] {
  const wanted = new Set(["xl/sharedStrings.xml", "xl/worksheets/sheet1.xml"]);
  const files = unzipSync(bytes, {
    filter: (f) => {
      if (!wanted.has(f.name)) return false;
      if (f.originalSize > MAX_XML_BYTES) throw new Error("import_file_too_large");
      return true;
    },
  });
  const sheet = files["xl/worksheets/sheet1.xml"];
  if (!sheet) throw new Error("import_xlsx_unreadable");
  const shared: string[] = [];
  const ss = files["xl/sharedStrings.xml"];
  if (ss) {
    for (const si of strFromU8(ss).matchAll(/<si>([\s\S]*?)<\/si>/gu)) {
      shared.push(decodeXml([...si[1]!.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/gu)].map((t) => t[1]).join("")));
    }
  }
  const rows: string[][] = [];
  for (const r of strFromU8(sheet).matchAll(/<row[^>]*>([\s\S]*?)<\/row>/gu)) {
    const cells: string[] = [];
    for (const c of r[1]!.matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/gu)) {
      const attrs = c[1]!;
      const ref = /r="([A-Z]+\d+)"/u.exec(attrs)?.[1] ?? "A1";
      const type = /t="(\w+)"/u.exec(attrs)?.[1] ?? "n";
      const body = c[2] ?? "";
      let value = "";
      if (type === "s") value = shared[Number(/<v>([\s\S]*?)<\/v>/u.exec(body)?.[1] ?? -1)] ?? "";
      else if (type === "inlineStr") value = decodeXml([...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/gu)].map((t) => t[1]).join(""));
      else value = decodeXml(/<v>([\s\S]*?)<\/v>/u.exec(body)?.[1] ?? "");
      cells[colIndex(ref)] = value;
    }
    rows.push(Array.from(cells, (v) => v ?? ""));
  }
  return rows.filter((row) => row.some((c) => c.trim() !== ""));
}

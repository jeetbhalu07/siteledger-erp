# ADR-0036 — Report rendering: print layout for PDF, minimal XLSX writer for Excel

Status: Accepted (2026-12-10, Phase 2).

## Decision
- **Excel.** A minimal XLSX writer (`src/lib/xlsx.ts`) over `fflate`, which is already a dependency: shared strings, number cells for amounts, text cells for everything else, and the same formula guard as CSV (`src/lib/csv.ts`). `exceljs` stays rejected (ADR-0031: `unzipper` advisory).
- **PDF.** Reports have a **print layout** (print stylesheet, A4, en/gu fonts). "PDF" is the browser's *Save as PDF* from that page. No server-side PDF dependency, which means no new attack surface and correct Gujarati shaping by the browser.
  - A server-side PDF library may be added later only if it passes `npm run audit:check` and the Trivy gate.
- **Parity.** Screen, print and XLSX are produced from the **same** metric-registry result object, and a parity test compares the totals.
- **Limits.** Exports are bounded (row cap per report, date range cap). Larger requests are refused with a message to narrow the filters.

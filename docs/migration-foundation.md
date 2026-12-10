# Historical data migration — foundation

Status: built in Phase 1 as staging and validation only. **No strategy is selected** (Q6–Q8, gate G6). The contractor confirmed that records come from **mixed sources**, but no sample has been supplied yet.

## Source categories (supported or planned — not a statement that each exists)
`EXCEL`, `CSV`, `GOOGLE_SHEETS_EXPORT`, `TALLY_EXPORT`, `OTHER_SOFTWARE_EXPORT`, `HANDWRITTEN_TRANSCRIBED`, `WHATSAPP`, `BANK_STATEMENT`, `RECEIPTS_INVOICES`, `MANUAL_ENTRY`.
Files are read today as CSV and the first sheet of XLSX. Google Sheets, Tally and other software are supported through their CSV/XLSX exports. No external integration is built in Phase 1. A dedicated Tally XML reader is deferred until a real export has been reviewed.

## Workflow (`src/modules/imports/service.ts`)
1. **Register a source** (`import_source`: kind, name, description, period covered, custodian).
2. **Upload** a file (`stageImport`), or **enter / transcribe rows** (`stageManual`), always against a source. Each batch records the extraction method: `FILE_PARSE`, `MANUAL_ENTRY`, `HUMAN_TRANSCRIPTION` or `AI_EXTRACTED`.
3. **Original references:** the file SHA-256 per batch, and `source_ref` per row (`file#row N`, or a page, message or receipt reference typed by the person).
4. **Normalize** into `import_row.normalized`: amounts to 2-dp strings (Indian grouping and ₹ accepted), dates to `yyyy-mm-dd`.
5. **Map fields** (automatic from English or Gujarati headers; editable with `remapImport`).
6. **Map accounts and sites** by code. Owners and counterparties are mapped later, when their modules exist.
7. **Duplicates:**
   - inside the file, or against already committed rows → `DUPLICATE` (blocks approval);
   - the same content in another live batch, often from another source → warning `import_warn_possible_duplicate`. It is never merged; approval needs an explicit acknowledgement, or the other batch is archived.
8. **Missing or ambiguous data** → row errors. Nothing is invented: a blank date, amount, account or reference stays an error.
9. **Validate** dates and amounts (one side per row, ≤ 2 decimals, no negatives).
10. **Dry run:** every validation writes only staging rows and a summary, never the ledger.
11. **Reconcile:** totals by side and by account class, difference, balanced flag.
12. **Approve** (`import.approve`):
    - no errors and no blocking duplicates;
    - opening balances must balance;
    - transcribed or AI-extracted batches need a recorded human review first (also a DB check);
    - for AI-extracted batches, the reviewer cannot also approve.
13. **Post** (`commitImport`) through the voucher and ledger engine as one opening voucher. This needs:
    - active accounting;
    - gate G6 recorded (`migration.strategy`);
    - a strategy of `OPENING_AT_CUTOVER` or `HYBRID` (not `FULL_HISTORY`);
    - as-of date = the approved cutover date;
    - no business entry dated before the cutover (anti-double-counting);
    - a re-validation that passes.
    The database allows only one posted opening entry per book.

Batches are kept forever (no delete). Committed, cancelled and **archived** batches are frozen. Archiving keeps records that cannot or should not be posted (for example history already covered by opening balances) in a clearly identified state, with a reason.

## Screens (advanced view, ADR-0032)
- **Old records** (`/imports`, `import.run`): register a source, download a CSV template, upload CSV/XLSX (`/api/imports/upload`: same-origin, 2 MB, 5000 rows, content sniffing; formulas and macros never run), or **type rows** (`/imports/manual`) with a per-row source reference and the extraction method.
- **Batch** (`/imports/[id]`): summary (rows, OK, problems, duplicates, possible duplicates, totals and balance), provenance (source, method, SHA-256, who added / checked / approved / recorded), column mapping editor (saving re-checks every row), rows filtered by status with each problem in words, and a problems CSV.
- **Steps:** mark checked (typed/AI rows) → approve (`import.approve`, duplicate acknowledgement) → record opening balances (`import.approve` + `voucher.post` + step-up; shown only when G6 allows it, otherwise the reason is shown) · cancel · keep for reference (reason).

## Strategies (kept available; none chosen)
- **Full history:** every past transaction posted. Historical commit is not implemented yet and stays disabled until a real source has been reviewed.
- **Opening balances at an approved cutover:** implemented behind G6.
- **Hybrid:** opening balances at the cutover. Older history is staged or archived for reference and never posted on top of the openings.

## Guarantees tested (`tests/integration/phase1-setup.test.ts`, `phase1-stakeholders.test.ts`)
- Staged imports post nothing.
- Duplicates cannot post twice.
- Cross-source duplicates are flagged, not merged.
- Unbalanced openings cannot be approved.
- An overlap with earlier entries is refused.
- A full-history strategy refuses opening balances.
- An AI or transcribed batch needs a review, and the reviewer of an AI batch cannot approve it.
- Provenance is kept on every row.

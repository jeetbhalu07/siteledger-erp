# ADR-0031 — Source-independent migration staging with provenance

Status: Accepted (2026-12-09, Phase 1). Details: `docs/migration-foundation.md`.

## Decision
- Every import batch belongs to a registered `import_source` and records its extraction method. Every row keeps its `source_ref`, and the batch keeps the file SHA-256.
- Staging and validation never write the ledger. Posting happens only through the voucher and ledger engine, as one opening voucher, behind gate G6 at the approved cutover. No earlier entries may exist (anti-double-counting).
- Duplicates are fingerprinted:
  - exact duplicates inside the file or against committed rows block approval;
  - matches with other live batches are warnings that need an explicit acknowledgement, and are never merged.
- Transcribed or AI-extracted batches need a recorded human review before approval (also a DB check). An AI batch reviewer cannot approve it.
- XLSX is read with `fflate` plus a minimal sheet reader. `exceljs` was rejected because its dependency `unzipper` carries a HIGH advisory (ADR-0026 gate).
- Batches are never deleted. Committed, cancelled and archived batches are frozen by trigger.

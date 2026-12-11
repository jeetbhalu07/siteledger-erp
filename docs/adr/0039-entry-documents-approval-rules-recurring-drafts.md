# ADR-0039 — Entry documents, rule-based approvals and recurring drafts

Status: Accepted (2026-12-10, Phase 2 Package 3: P2-M6, P2-M7).

## Context
Phase 2 needs bill/receipt photos on entries, approval rules by amount, category and site with separation of duties,
and recurring entries (site rent, equipment hire). Approval and posting must stay separate, nothing may be recorded
automatically, and the contractor's own thresholds are an owner decision (doc 15 #12) that has not been made.

## Decision
**Documents (P2-M6)**
- Purpose `entry-document`: JPEG/PNG/WebP/PDF, magic-byte checked, ≤ 10 MB, ≤ 20 per entry, encrypted at rest (ADR-0020).
- **Metadata removed on the server for every image upload** (`src/server/files/metadata.ts`): JPEG EXIF/XMP, IPTC, comments and other app segments — including segments between the scans of a progressive JPEG — and anything after the end-of-image marker; PNG and WebP keep only an allow-list of image chunks (text, time, EXIF, XMP and unknown/private chunks are dropped). Only the orientation and the capture time are kept (a minimal EXIF), so photos display upright and the date stays as evidence. Malformed images are refused. The stored SHA-256 is of the cleaned bytes.
- **Pixel limit**: the picture size is read from the image header; images over 12 000 px on a side or 50 megapixels are refused (`IMAGE_LIMITS`, a technical limit), so a small file declaring a huge picture cannot freeze a viewer's browser.
- **Originals**: PDFs are stored byte-for-byte, including any metadata they carry. Whether this meets a particular legal retention requirement has **not** been reviewed; it is the CA's/owner's question.
- **Client compression** (`DocumentPicker`): photos over 500 KB or 2000 px are re-encoded as JPEG in the browser (orientation applied). PDFs and small photos are sent unchanged, so legally required originals (PDF bills) are kept byte-for-byte.
- Upload is unlinked first, then linked to an entry (`linkEntryDocuments`, audit `voucher.attach`). An unlinked file is readable only by its uploader; a linked one only by users who can see that entry (`voucherScope`). Every download is audited (`file.download`).
- Documents can be removed (soft delete, reason, audit `voucher.detach`) only while the entry is a DRAFT; afterwards they are kept (DB trigger `attachment_entry_guard`).

**Approval rules (P2-M7)**
- `approval_rule`: optional kind, minimum amount (`NUMERIC(18,2)`), category and site; all set conditions must match; optional "bill required". Managed with `approval.rules.manage` (owner, super admin). **No rules are seeded** — values are the owner's; tests use synthetic rules.
- An entry needs approval if the business-setup policy `approval.vouchers` says so, or an active rule matches. Opening balances are not routed by rules.
- **Separation of duties**: never approved by its creator or submitter (app check) and DB CHECK `voucher_approval_sod` (approved_by ≠ created_by). The only exception is an **imported opening balance** (`intent = OPENING_BALANCE` with an import batch): it is approved as a batch (`import.approve`, audited) and committed only through gate G6, with reviewer/approver separation for extracted data. Trigger `voucher_import_provenance` makes that provenance unforgeable: `import_batch_id` can be set only when the entry is created, only on an opening balance, only from an APPROVED batch of the same organization; it never changes afterwards; one entry per batch (unique index); and such an entry can be marked approved only by the batch's approver. Payments, receipts, journals, quick entries and recurring drafts can never use the exception.
- **Reapproval after material change**: at approval, a fingerprint of the money details (kind, date, amount, book, category, site, party, mode, lines) is stored; posting refuses a mismatch (`voucher_approval_stale`). While pending or approved, those columns cannot change (trigger `voucher_approval_freeze`); a change requires return to draft, which clears the approval.
- Approval never posts. Posting is a separate step needing `voucher.post`. Rejection = return to draft with a reason (shown to the preparer).
- Approver role: the brief's "role" condition is implemented as the `voucher.approve` permission, not as a rule column.

**Recurring drafts (P2-M7)**
- `recurring_template` (monthly day or weekday, start/end, ACTIVE/PAUSED/ENDED) and `recurring_occurrence` (unique per template and date).
- The worker job `recurring-drafts` (daily 05:15 IST) and "make due drafts now" create **drafts only**, in the preparer's name, through `createDraft` with a deterministic client key per date. The template row is locked during generation; the unique occurrence prevents duplicates across retries, restarts and concurrent runs. A deleted draft is not recreated. Failures (e.g. the preparer lost site access) are stored as FAILED occurrences and audited. Catch-up is capped at 31 dates.
- Resuming continues from today; past dates are never generated. Suspended organizations get no drafts (`recurring_due` joins `organization.status = ACTIVE`). A recurring draft is an ordinary draft: recording it re-checks activation, gates, approval, documents and the accounting period.

## Pre-merge review (2026-12-11)
A focused review before merging PR #8 found and fixed: the database exception was keyed only on `import_batch_id` (now opening balances only, with the provenance trigger); no pixel-size limit; JPEG data after the first scan or after the end marker was not cleaned; PNG/WebP used a drop-list instead of an allow-list; suspended organizations still received recurring drafts. Each has a regression test. This is a technical review, not CA approval of historical balances.

## Consequences
- Old site photos uploaded before this change keep their metadata; new uploads (all purposes) are cleaned.
- The approval thresholds, the document requirement and recurring amounts remain owner decisions; nothing is pre-filled.

# 05 — Database Schema (Prisma draft)

> **Phase 0 as built (2026-12-08):** `prisma/schema.prisma` + `prisma/migrations/` are authoritative for the foundation tables. Naming differences from this document: Company → `Organization` (multi-tenant, RLS on `organization_id`), UserRole → `MembershipRole` via `Membership`, UserSiteAccess → `MembershipSite`, BackupRun → `OpsRun` (backups, restore tests, jobs). Added: `LoginChallenge`, `RateLimitBucket`. `NumberSequence` deferred to Phase 1. Database sessions run in UTC (ADR-0021).

> **Phase 1 additions (2026-12-09):** ledger core, business setup, chart, cash/bank, vouchers and import staging tables (migrations `20261209120000_ledger_core` … `20261209160000_stakeholders_sources_undecided`, ADR-0028–0031). `20261210090000_voucher_client_key` adds `voucher.client_key UUID NULL` with `UNIQUE (organization_id, client_key)`: the entry form generates the key once, so a repeated submit returns the same draft (ADR-0032). The column is frozen on posted vouchers by `voucher_guard`.

Conventions
- IDs: `cuid2` strings (`@default(cuid())`); human codes (`ST-2026-001`, `PAY/2026-27/000123`) in separate unique columns.
- Money: `Decimal @db.Decimal(18,2)`. Quantities: `Decimal(18,3)`. Rates: `Decimal(18,4)`.
- Business dates: `@db.Date` (no time zone ambiguity). Event times: `DateTime @db.Timestamptz`.
- Every mutable table: `createdAt, updatedAt, createdById, updatedById, version`. Soft delete (`deletedAt`) only on master data; **financial documents are never deleted** — they are cancelled/reversed.
- `companyId` on top-level tables for future multi-firm (single value in v1).
- DB-level CHECK constraints added via raw SQL in migrations (Prisma can't express them).

Version 2 (2026-12-08). This is the target schema; it will be introduced incrementally per phase (doc 13).

> **Implemented in Phase 2 PR 1 (2026-12-10, migration `20261210120000_phase2_parties_sites`) — this replaces the sketch below where they differ:**
> - `party`: per-organization `code` (P-0001…), `name_key` for the duplicate check, `kinds PartyKind[]` (screens offer CLIENT/SUPPLIER/CONTRACTOR/OTHER), contact and address columns, `gstin` (unique per organization when present; recorded only), `pan_enc`/`pan_masked` and `bank_enc`/`bank_masked` (AES-256-GCM, app-level). **No `openingBalance` column** — opening balances go only through the import staging (gate G6). No `deletedAt`: a guard trigger refuses deletes; parties are made inactive.
> - `site` (extended): `name_gu`, `client_party_id` (FK to party), `project_type`, `contract_type` (enums), `contract_amount` (record only, nullable), contract/start/expected/actual dates, `retention_pct` (record only), address columns, `latitude`/`longitude`, site contact, `supervisor_membership_id` (one supervisor; other staff via `membership_site`), `progress_pct` (copy of the newest reading), `version`. No `estimatedBudget` (budgets are `site_budget_line`, PR 2). A guard trigger refuses deletes and the status `CLOSED` (financial closure, Phase 7).
> - `site_milestone` (title en/gu, planned/done date, status, order), `site_progress` (append-only readings), `site_change_order` (number, description, signed amount, status; record only), `site_status_change` (append-only from/to/reason). Site photos/documents are `attachment` rows with `owner_type='site'` and purpose `site-photo` / `site-document` (no separate `site_document` table).
> - All new tables: RLS `tenant_isolation`; history tables append-only (UPDATE/DELETE revoked + trigger).
> - `RojmelEntry` is **not** a table: the Rojmel is the voucher (ADR-0033); `voucher` gains category/party/payment-mode columns in PR 2/4.

```prisma
// ───────────── CORE / SECURITY ─────────────
enum LegalStructure { PROPRIETORSHIP PARTNERSHIP LLP PRIVATE_LIMITED }
model Company {
  id            String  @id @default(cuid())
  name          String
  nameGu        String?
  legalName     String?
  businessType  String   @default("CONSTRUCTION_CONTRACTOR")
  gstin         String?
  pan           String?  // encrypted
  address       String?
  stateCode     String?  // GST state code, from setup (not assumed)
  baseCurrency  String   @default("INR")
  timezone      String   @default("Asia/Kolkata")
  setupCompletedAt DateTime? @db.Timestamptz
}

// Effective-dated, typed-by-key business policies. No business constants in code.
// Keys (validated by a Zod registry in code): legal.structure, tax.gst.mode (NONE|REGULAR|COMPOSITION),
// tax.gst.defaultRateId, tax.tds.enabled, revenue.method (INVOICE), revenue.wipAccrual (bool),
// overhead.method, budget.warnPct, approval.rules, site.etcMethod, owner.paidExpenseCredit (CURRENT|CAPITAL),
// partner.capitalMode (FIXED|FLUCTUATING), labour.weekStartDay, rojmel.duplicateWindowMin …
model PolicySetting {
  id            String   @id @default(cuid())
  companyId     String
  key           String
  value         Json
  effectiveFrom DateTime @db.Date
  lockedAt      DateTime? @db.Timestamptz   // set when first voucher posts under it (for "hard" policies)
  changedById   String
  reason        String?
  @@unique([companyId, key, effectiveFrom])
}

model Owner {                       // proprietor / partner / director
  id              String  @id @default(cuid())
  companyId       String
  partyId         String  @unique  // party kind OWNER
  userId          String? @unique  // if the owner logs in
  title           String  // Proprietor | Partner | Director (derived from legal structure, editable)
  profitSharePct  Decimal? @db.Decimal(7,4)   // partnership/LLP; must sum to 100 across active owners
  capitalMode     String?  // FIXED | FLUCTUATING (partnership)
  paidExpenseCredit String @default("CURRENT") // CURRENT | CAPITAL (owner-paid expense treatment, doc 08 §3.2)
  personalBookEnabled Boolean @default(false)
  joinedOn        DateTime? @db.Date
  leftOn          DateTime? @db.Date
}

enum BookKind { BUSINESS OWNER_PERSONAL }
model Book { id String @id @default(cuid()); companyId String; kind BookKind; ownerId String? @unique; name String }

// Posting templates refer to roles; this maps roles → real accounts (seeded from legal-structure CoA template).
model AccountRoleMap { companyId String; bookId String; role String /* OWNER_CURRENT, GST_INPUT_CGST, WAGES_PAYABLE … */; accountId String; @@id([companyId, bookId, role]) }

model User {
  id            String    @id @default(cuid())
  name          String
  email         String?   @unique
  phone         String?   @unique
  passwordHash  String
  locale        String    @default("en") // en | gu
  isActive      Boolean   @default(true)
  mfaSecret     String?   // encrypted
  lastLoginAt   DateTime? @db.Timestamptz
  failedLogins  Int       @default(0)
  lockedUntil   DateTime? @db.Timestamptz
  roles         UserRole[]
  siteAccess    UserSiteAccess[]
  allSites      Boolean   @default(false) // owner/accountant/admin
  approvalLimit Decimal?  @db.Decimal(18,2)
  sessions      Session[]
}
model Role       { id String @id @default(cuid()); key String @unique; name String; isSystem Boolean @default(false); permissions RolePermission[]; users UserRole[] }
model RolePermission { roleId String; permission String /* e.g. "rojmel.approve" */; @@id([roleId, permission]) }
model UserRole   { userId String; roleId String; @@id([userId, roleId]) }
model UserSiteAccess { userId String; siteId String; @@id([userId, siteId]) }
model Session    { id String @id; userId String; expires DateTime @db.Timestamptz; ip String?; userAgent String? }

model AuditLog {
  id         BigInt   @id @default(autoincrement())
  at         DateTime @default(now()) @db.Timestamptz
  userId     String?
  action     String   // create|update|approve|reject|post|reverse|login|export|close|reopen…
  entity     String
  entityId   String
  before     Json?
  after      Json?
  ip         String?
  requestId  String?
  prevHash   String
  hash       String   @unique
  @@index([entity, entityId])
  @@index([userId, at])
}  // app DB user has INSERT/SELECT only on this table (no UPDATE/DELETE)

model NumberSequence { key String @id /* "PAY:2026-27" */; next Int }

// ───────────── ACCOUNTING ─────────────
model FiscalYear {
  id        String @id @default(cuid())
  label     String @unique  // "2026-27"
  startDate DateTime @db.Date   // 2026-04-01
  endDate   DateTime @db.Date   // 2027-03-31
  status    FyStatus @default(OPEN) // OPEN | CLOSED
  periods   AccountingPeriod[]
}
model AccountingPeriod { id String @id @default(cuid()); fiscalYearId String; month Int; startDate DateTime @db.Date; endDate DateTime @db.Date; locked Boolean @default(false) }

enum AccountType { ASSET LIABILITY EQUITY INCOME EXPENSE }
model Account {
  id          String  @id @default(cuid())
  bookId      String
  code        String                 // unique per book: @@unique([bookId, code])
  name        String
  nameGu      String?
  type        AccountType
  subType     String  // CASH, BANK, RECEIVABLE, PAYABLE, INVENTORY, ADVANCE, OWNER_CAPITAL, OWNER_CURRENT, DRAWINGS, LOAN, GST_INPUT, GST_OUTPUT, TDS, DIRECT_COST, INDIRECT_COST, REVENUE …
  parentId    String?
  isGroup     Boolean @default(false) // groups can't be posted to
  requiresParty Boolean @default(false) // AR/AP/advances/owner → party mandatory
  requiresSite  Boolean @default(false) // direct cost accounts
  isSystem    Boolean @default(false)
  isActive    Boolean @default(true)
  custodianUserId String? // for supervisor imprest cash accounts
}

model CostHead { id String @id @default(cuid()); code String @unique; name String; nameGu String?; kind CostKind /* LABOUR MATERIAL SUBCONTRACT MACHINERY TRANSPORT OTHER_DIRECT OVERHEAD */ }

enum VoucherType { RECEIPT PAYMENT CONTRA JOURNAL SALES PURCHASE DEBIT_NOTE CREDIT_NOTE STOCK WAGE OPENING }
enum EntryStatus { POSTED REVERSED }
model JournalEntry {
  id           String   @id @default(cuid())
  bookId       String                   // BUSINESS or an OWNER_PERSONAL book
  number       String                   // "PAY/2026-27/000123", unique per book
  type         VoucherType
  intent       String                   // user-level intent, e.g. OWNER_PAID_EXPENSE, WAGE_PAYMENT, EXPENSE_PAID
  affectsPnL   Boolean                  // derived from template; DB check vs. line account types
  paidVia      String?                  // BUSINESS_CASH | BUSINESS_BANK | IMPREST | OWNER | CREDIT (derived from credit line)
  paidByPartyId String?                 // owner party / custodian's party
  linkedEntryId String?                 // business ↔ personal-book mirror entry
  templateVersion String                // posting template id@version that produced the lines
  date         DateTime @db.Date
  periodId     String
  narration    String?
  sourceType   String   // RojmelEntry | VendorBill | WageRun | ClientInvoice | OwnerTransaction | StockMove | Manual …
  sourceId     String
  status       EntryStatus @default(POSTED)
  reversalOfId String?  @unique
  postedById   String
  postedAt     DateTime @default(now()) @db.Timestamptz
  lines        JournalLine[]
  @@index([date]) @@index([sourceType, sourceId])
}
model JournalLine {
  id         String  @id @default(cuid())
  entryId    String
  lineNo     Int
  accountId  String
  debit      Decimal @default(0) @db.Decimal(18,2)
  credit     Decimal @default(0) @db.Decimal(18,2)
  siteId     String?
  partyId    String?
  costHeadId String?
  taxRateId  String?
  memo       String?
  reconciledStatementLineId String?
  @@index([accountId, siteId]) @@index([partyId]) @@index([siteId, costHeadId])
}
// SQL CHECKs: (debit >= 0 AND credit >= 0 AND (debit = 0) <> (credit = 0))
// Deferred constraint trigger: SUM(debit) = SUM(credit) per entry_id at commit.
// Trigger: reject INSERT when period locked; reject UPDATE/DELETE of lines (immutable).

model BankAccount { id String @id @default(cuid()); accountId String @unique; bankName String; accountNo String; ifsc String?; upiId String? }
model BankStatementLine { id String @id @default(cuid()); bankAccountId String; date DateTime @db.Date; description String; ref String?; debit Decimal @db.Decimal(18,2); credit Decimal @db.Decimal(18,2); balance Decimal? @db.Decimal(18,2); importBatch String; matched Boolean @default(false) }

model TaxRate { id String @id @default(cuid()); name String; rate Decimal @db.Decimal(6,3); kind TaxKind /* GST TDS */; section String?; isActive Boolean @default(true) }

model CashDayClose { id String @id @default(cuid()); accountId String; date DateTime @db.Date; systemBalance Decimal @db.Decimal(18,2); countedBalance Decimal @db.Decimal(18,2); difference Decimal @db.Decimal(18,2); closedById String; @@unique([accountId, date]) }

// ───────────── PARTIES ─────────────
enum PartyKind { CLIENT SUPPLIER CONTRACTOR WORKER OWNER EMPLOYEE LENDER OTHER }
model Party {
  id        String @id @default(cuid())
  code      String @unique
  name      String
  nameGu    String?
  kinds     PartyKind[]
  phone     String?
  email     String?
  gstin     String?
  pan       String?   // encrypted at rest (app-level)
  address   String?
  stateCode String?
  bankDetails Json?   // encrypted
  openingBalance Decimal @default(0) @db.Decimal(18,2) // posted via OPENING voucher
  isActive  Boolean @default(true)
  deletedAt DateTime?
}

// ───────────── SITES ─────────────
enum SiteStatus { UPCOMING ACTIVE ON_HOLD COMPLETED CLOSED }
model Site {
  id              String @id @default(cuid())
  code            String @unique
  name            String
  clientId        String
  projectType     String   // Residential, Commercial, Road, Renovation…
  address         String
  city            String?
  geo             Json?
  contractValue   Decimal  @db.Decimal(18,2)
  estimatedBudget Decimal  @db.Decimal(18,2)
  startDate       DateTime? @db.Date
  expectedEndDate DateTime? @db.Date
  actualEndDate   DateTime? @db.Date
  status          SiteStatus @default(UPCOMING)
  progressPct     Decimal  @default(0) @db.Decimal(5,2)
  supervisorIds   String[]
  retentionPct    Decimal? @db.Decimal(5,2)
  closedAt        DateTime? @db.Timestamptz
}
model SiteBudgetLine { siteId String; costHeadId String; amount Decimal @db.Decimal(18,2); @@id([siteId, costHeadId]) }
model Milestone { id String @id @default(cuid()); siteId String; name String; plannedDate DateTime? @db.Date; doneDate DateTime? @db.Date; weightPct Decimal @db.Decimal(5,2); progressPct Decimal @default(0) @db.Decimal(5,2) }
model ChangeOrder { id String @id @default(cuid()); siteId String; number String; description String; amount Decimal @db.Decimal(18,2); costEstimate Decimal? @db.Decimal(18,2); status String /* DRAFT APPROVED_BY_CLIENT REJECTED */; approvedOn DateTime? @db.Date }
model SiteDocument { id String @id @default(cuid()); siteId String; kind String /* PHOTO DRAWING CONTRACT OTHER */; attachmentId String; takenOn DateTime? @db.Date; caption String? }
model SiteClosure { id String @id @default(cuid()); siteId String; closedOn DateTime @db.Date; snapshot Json /* frozen closure report */; checklist Json; closedById String; reopenedAt DateTime?; reopenedById String?; reopenReason String? }

// ───────────── CRM ─────────────
model Lead { id String @id @default(cuid()); partyId String?; name String; phone String?; source String?; stage String; estValue Decimal? @db.Decimal(18,2); ownerUserId String?; nextFollowUp DateTime? @db.Date; lostReason String? }
model FollowUp { id String @id @default(cuid()); leadId String?; partyId String?; dueAt DateTime @db.Timestamptz; note String; doneAt DateTime? }
model Quotation { id String @id @default(cuid()); number String @unique; leadId String?; partyId String; date DateTime @db.Date; validTill DateTime? @db.Date; status String; subtotal Decimal @db.Decimal(18,2); taxTotal Decimal @db.Decimal(18,2); total Decimal @db.Decimal(18,2); items QuotationItem[] }
model QuotationItem { id String @id @default(cuid()); quotationId String; description String; unit String; qty Decimal @db.Decimal(18,3); rate Decimal @db.Decimal(18,4); amount Decimal @db.Decimal(18,2); taxRateId String? }
model Contract { id String @id @default(cuid()); siteId String @unique; quotationId String?; signedOn DateTime @db.Date; value Decimal @db.Decimal(18,2); terms String?; retentionPct Decimal? @db.Decimal(5,2) }
model PaymentMilestone { id String @id @default(cuid()); contractId String; name String; pct Decimal? @db.Decimal(5,2); amount Decimal @db.Decimal(18,2); dueDate DateTime? @db.Date; invoiceId String? }
model ClientInvoice { id String @id @default(cuid()); number String @unique; siteId String; partyId String; date DateTime @db.Date; kind String /* RA_BILL FINAL ADVANCE_INVOICE CHANGE_ORDER */; taxable Decimal @db.Decimal(18,2); cgst Decimal @db.Decimal(18,2); sgst Decimal @db.Decimal(18,2); igst Decimal @db.Decimal(18,2); retention Decimal @default(0) @db.Decimal(18,2); tdsByClient Decimal @default(0) @db.Decimal(18,2); total Decimal @db.Decimal(18,2); status String; journalEntryId String? @unique }
model ClientReceipt { id String @id @default(cuid()); number String @unique; partyId String; siteId String?; date DateTime @db.Date; amount Decimal @db.Decimal(18,2); mode String; accountId String; isAdvance Boolean; journalEntryId String @unique }
model ReceiptAllocation { receiptId String; invoiceId String; amount Decimal @db.Decimal(18,2); @@id([receiptId, invoiceId]) }

// ───────────── VENDORS ─────────────
model VendorAgreement { id String @id @default(cuid()); partyId String; siteId String?; kind String /* RATE_CONTRACT WORK_ORDER RENTAL */; number String; value Decimal? @db.Decimal(18,2); terms String?; validFrom DateTime? @db.Date; validTo DateTime? @db.Date }
model VendorBill { id String @id @default(cuid()); number String @unique; supplierRef String; partyId String; siteId String?; date DateTime @db.Date; kind String /* MATERIAL SERVICE SUBCONTRACT RENT OTHER */; taxable Decimal @db.Decimal(18,2); gstTotal Decimal @db.Decimal(18,2); tdsAmount Decimal @default(0) @db.Decimal(18,2); total Decimal @db.Decimal(18,2); status String; journalEntryId String? @unique; items VendorBillItem[]; @@unique([partyId, supplierRef]) }
model VendorBillItem { id String @id @default(cuid()); billId String; materialId String?; description String; qty Decimal? @db.Decimal(18,3); rate Decimal? @db.Decimal(18,4); amount Decimal @db.Decimal(18,2); taxRateId String?; costHeadId String?; deliverTo String /* STORE | SITE_STOCK | SITE_CONSUME */; locationId String? }
model VendorPayment { id String @id @default(cuid()); number String @unique; partyId String; date DateTime @db.Date; amount Decimal @db.Decimal(18,2); accountId String; isAdvance Boolean; journalEntryId String @unique }
model PaymentAllocation { paymentId String; billId String; amount Decimal @db.Decimal(18,2); @@id([paymentId, billId]) }

// ───────────── LABOUR ─────────────
enum WageType { DAILY HOURLY MONTHLY PIECE_RATE CONTRACT }
model WorkerCategory { id String @id @default(cuid()); name String; nameGu String? }   // Mason, Helper… (data, not enum)
model Worker { id String @id @default(cuid()); partyId String @unique; categoryId String; contractorPartyId String? /* thekedar */; idProofAttachmentId String?; photoAttachmentId String?; joinedOn DateTime? @db.Date; isActive Boolean @default(true) }
model WageRate { id String @id @default(cuid()); workerId String; wageType WageType; rate Decimal @db.Decimal(18,2); effectiveFrom DateTime @db.Date; @@unique([workerId, effectiveFrom]) }

// Configurable rules — no numbers in code.
model WageRuleSet {
  id String @id @default(cuid()); name String; version Int
  standardHours        Decimal @db.Decimal(5,2)
  halfDayFactor        Decimal @db.Decimal(5,4)
  otMode               String  // MULTIPLIER | FIXED | NONE
  otMultiplier         Decimal? @db.Decimal(6,3)
  otFixedRate          Decimal? @db.Decimal(18,2)
  paidHolidayFactor    Decimal @db.Decimal(5,4)  // 0 = unpaid
  holidayWorkedMultiplier Decimal @db.Decimal(6,3)
  weeklyOffDays        Int[]   // 0=Sun…
  monthlyDaysBasis     String  // CALENDAR | FIXED_26 | FIXED_30 (monthly wage pro-rata)
}
model WageRuleAssignment { id String @id @default(cuid()); scope String /* COMPANY SITE CATEGORY WORKER */; scopeId String?; ruleSetId String; effectiveFrom DateTime @db.Date }
model Holiday { id String @id @default(cuid()); date DateTime @db.Date; name String; nameGu String?; siteId String? /* null = all sites */; paid Boolean }

model LabourContractorTerms { partyId String @id; mode String /* LABOUR_SUPPLY | WORK_CONTRACT | BOTH */; commissionType String /* NONE PER_WORKER_DAY PERCENT */; commissionValue Decimal? @db.Decimal(18,4); effectiveFrom DateTime @db.Date }

enum AttendanceStatus { PRESENT HALF_DAY ABSENT PAID_LEAVE HOLIDAY_WORKED PAID_HOLIDAY WEEKLY_OFF }
model Attendance {
  id String @id @default(cuid())
  workerId String; siteId String; date DateTime @db.Date
  status AttendanceStatus
  hoursWorked Decimal? @db.Decimal(5,2)   // hourly workers
  otHours  Decimal @default(0) @db.Decimal(5,2)
  wageType WageType                       // frozen
  rate     Decimal @db.Decimal(18,2)      // frozen
  ruleSetId String; ruleSetVersion Int    // frozen
  amount   Decimal @db.Decimal(18,2)      // computed by wage engine
  payToPartyId String                     // worker or thekedar
  wageRunId String?
  markedById String
  @@unique([workerId, date])              // split-day across sites → later (via hours)
  @@index([siteId, date])
}
model PieceWorkEntry { id String @id @default(cuid()); siteId String; date DateTime @db.Date; workerId String?; contractorPartyId String?; activity String; unit String; qty Decimal @db.Decimal(18,3); rate Decimal @db.Decimal(18,4); amount Decimal @db.Decimal(18,2); wageRunId String?; measuredById String }
model WageRun { id String @id @default(cuid()); number String @unique; periodFrom DateTime @db.Date; periodTo DateTime @db.Date; siteId String?; total Decimal @db.Decimal(18,2); journalEntryId String @unique }
model LabourAdvance { id String @id @default(cuid()); workerId String; date DateTime @db.Date; amount Decimal @db.Decimal(18,2); accountId String; siteId String?; journalEntryId String @unique }
model WagePayment { id String @id @default(cuid()); workerId String; date DateTime @db.Date; gross Decimal @db.Decimal(18,2); advanceRecovered Decimal @db.Decimal(18,2); netPaid Decimal @db.Decimal(18,2); accountId String; journalEntryId String @unique }

// ───────────── ROJMEL ─────────────
enum RojmelStatus { DRAFT SUBMITTED APPROVED REJECTED POSTED CANCELLED }
model ExpenseCategory { id String @id @default(cuid()); name String; nameGu String?; icon String?; accountId String; costHeadId String?; direction String /* IN OUT */; requiresSite Boolean; isOwnerPersonal Boolean @default(false); bookKind BookKind @default(BUSINESS); sortOrder Int @default(0); isActive Boolean @default(true) }
model RojmelEntry {
  id String @id @default(cuid())
  idempotencyKey String @unique
  date DateTime @db.Date
  direction String           // IN | OUT | TRANSFER
  categoryId String?
  amount Decimal @db.Decimal(18,2)
  siteId String?
  partyId String?
  personResponsibleId String? // user or party who spent/received
  mode String                // CASH BANK UPI CREDIT CHEQUE
  fromAccountId String?      // cash/bank account used
  toAccountId String?        // for transfers
  paidByOwnerId String?      // set when "Owner paid" chip chosen → OWNER_PAID_EXPENSE intent
  description String?
  status RojmelStatus @default(DRAFT)
  recurringTemplateId String?
  journalEntryId String? @unique
}
model ApprovalStep { id String @id @default(cuid()); entity String; entityId String; level Int; approverId String?; decision String?; decidedAt DateTime?; comment String? }
model RecurringTemplate { id String @id @default(cuid()); name String; payload Json; rrule String /* monthly on 5th… */; nextRunOn DateTime @db.Date; isActive Boolean }

// ───────────── OWNER ─────────────
model OwnerTransaction {
  id String @id @default(cuid())
  idempotencyKey String @unique
  ownerId String
  date DateTime @db.Date
  kind String  // CAPITAL_IN | WITHDRAWAL | BUSINESS_PAID_PERSONAL | OWNER_PAID_EXPENSE | OWNER_PAID_LABOUR |
               // OWNER_PAID_BILL | OWNER_PAID_PURCHASE | REIMBURSEMENT | LOAN_IN | LOAN_REPAY | PERSONAL_OWN_POCKET
  amount Decimal @db.Decimal(18,2)
  categoryId String?      // expense category (purchase, transport, misc…)
  siteId String?
  targetPartyId String?   // worker / supplier / contractor paid by owner
  allocations Json?       // bill or wage allocations
  businessAccountId String?  // business cash/bank side, if any
  personalAccountId String?  // owner's personal cash/bank (personal book)
  description String?
  status String           // DRAFT | POSTED | CANCELLED
  journalEntryId String?  @unique   // business book entry
  personalEntryId String? @unique   // personal book mirror
}
model Loan { id String @id @default(cuid()); lenderPartyId String; accountId String; principal Decimal @db.Decimal(18,2); interestRate Decimal? @db.Decimal(6,3); startDate DateTime @db.Date; tenureMonths Int?; emi Decimal? @db.Decimal(18,2) }

// ───────────── INVENTORY ─────────────
model Material { id String @id @default(cuid()); code String @unique; name String; nameGu String?; unit String; hsn String?; taxRateId String?; category String? }
model StockLocation { id String @id @default(cuid()); name String; kind String /* CENTRAL_STORE SITE */; siteId String? @unique }
enum StockMoveType { RECEIPT ISSUE TRANSFER_OUT TRANSFER_IN RETURN_TO_SUPPLIER WASTAGE ADJUSTMENT OPENING }
model StockMove { id String @id @default(cuid()); date DateTime @db.Date; type StockMoveType; materialId String; locationId String; qty Decimal @db.Decimal(18,3) /* +in −out */; unitCost Decimal @db.Decimal(18,4); value Decimal @db.Decimal(18,2); refType String?; refId String?; journalEntryId String? }
model StockBalance { materialId String; locationId String; qty Decimal @db.Decimal(18,3); value Decimal @db.Decimal(18,2); @@id([materialId, locationId]) } // maintained in same tx; CHECK qty >= 0
model PurchaseOrder { id String @id @default(cuid()); number String @unique; partyId String; siteId String?; date DateTime @db.Date; status String; total Decimal @db.Decimal(18,2) } // Phase 7

// ───────────── MACHINERY ─────────────
model Equipment { id String @id @default(cuid()); code String @unique; name String; ownership String /* OWNED RENTED */; vendorPartyId String?; rentRate Decimal? @db.Decimal(18,2); rentUnit String? /* DAY HOUR MONTH */; purchaseValue Decimal? @db.Decimal(18,2); assetAccountId String? }
model EquipmentAllocation { id String @id @default(cuid()); equipmentId String; siteId String; fromDate DateTime @db.Date; toDate DateTime? @db.Date }
model EquipmentCost { id String @id @default(cuid()); equipmentId String; siteId String?; date DateTime @db.Date; kind String /* RENT FUEL MAINTENANCE REPAIR OPERATOR */; qty Decimal? @db.Decimal(18,3); amount Decimal @db.Decimal(18,2); journalEntryId String? @unique }

// ───────────── FILES ─────────────
model Attachment { id String @id @default(cuid()); key String @unique; fileName String; mime String; size Int; sha256 String; ownerType String; ownerId String; uploadedById String; uploadedAt DateTime @default(now()) @db.Timestamptz }
```

```prisma
// ───────────── SITE PROGRESS & WIP (v2) ─────────────
model SiteProgress { id String @id @default(cuid()); siteId String; asOf DateTime @db.Date; progressPct Decimal @db.Decimal(5,2); source String /* MILESTONES | ENGINEER | MANUAL */; certifiedById String?; note String? }
model SiteCostEstimate { siteId String; costHeadId String; asOf DateTime @db.Date; estimateToComplete Decimal @db.Decimal(18,2); byId String; @@id([siteId, costHeadId, asOf]) } // MANUAL etc method
model WipAdjustment { id String @id @default(cuid()); siteId String; periodEnd DateTime @db.Date; progressPct Decimal @db.Decimal(5,2); amount Decimal @db.Decimal(18,2); journalEntryId String @unique; reversalEntryId String? @unique; approvedById String } // only when policy revenue.wipAccrual = true

// ───────────── UX SUPPORT ─────────────
model UserPreference { userId String; key String /* uiMode, lastSiteId, pinnedCategories … */; value Json; @@id([userId, key]) }
model CategoryUsage { userId String; siteId String; categoryId String; count Int; lastUsedAt DateTime @db.Timestamptz; @@id([userId, siteId, categoryId]) }
model UxMetric { id BigInt @id @default(autoincrement()); action String; ms Int; deviceClass String; at DateTime @default(now()) @db.Timestamptz } // anonymous

// ───────────── OPERATIONS ─────────────
model BackupRun { id String @id @default(cuid()); kind String /* BASE WAL_CHECK FILES RESTORE_TEST */; startedAt DateTime @db.Timestamptz; finishedAt DateTime? @db.Timestamptz; status String; sizeBytes BigInt?; checksum String?; location String; details Json? }
```

## v2 change summary (2026-12-08)
- Added `PolicySetting` (effective-dated configuration), `Owner` (multiple owners, profit share, capital mode), `Book` (business vs owner personal), `AccountRoleMap` (posting templates use roles, not codes).
- `JournalEntry` gains `bookId, intent, affectsPnL, paidVia, paidByPartyId, linkedEntryId, templateVersion`.
- Labour reworked: `WageType` (daily/hourly/monthly/piece/contract), `WageRate` history, `WageRuleSet` + assignments + `Holiday`, thekedar terms, `PieceWorkEntry`, attendance freezes rule version.
- Owner transactions expanded to all owner intents, with a personal-book mirror.
- Site progress, cost estimates and optional WIP adjustments; UX tables; backup run log.
- `Company.settings` JSON removed in favour of validated `PolicySetting`.

## Phase 2 PR 2 implementation note (2026-12-10)
Migration `20261211120000_phase2_categories_budgets`:
- `cost_head` (code unique per org, kind, sort, active), `entry_category` (direction IN/OUT, account, optional cost head, `source_role`, `requires_site`, `restricted`, status DRAFT/APPROVED with approver), `site_budget_revision`, `site_budget_line` — RLS `tenant_isolation`, no DELETE/TRUNCATE grants (lines: no TRUNCATE).
- `voucher` gains `category_id`, `party_id`, `payment_mode`, `site_id`, `repeat_of_id` (composite FKs within the organization; indexes on site/date and category).
- Triggers: `entry_category_mapping`, `site_budget_revision_freeze`, `site_budget_line_guard`, and the `keep_master_record` guards. CHECKs: approved category has approver, budget SoD, non-negative amounts.
- `site_supervisor` gains `voucher.read`, `voucher.create`.

## Phase 2 Package 3 implementation note (2026-12-10)
Migration `20261212120000_phase2_attachments_approvals_recurring` (ADR-0039):
- `approval_rule` (organization, name, intent?, min_amount NUMERIC(18,2)? > 0, category?, site?, require_document, is_active, version); RLS; no delete.
- `recurring_template` (name, intent MONEY_OUT|MONEY_IN, payload JSON = quick-entry payload without the date, site?, frequency MONTHLY|WEEKLY, day_of_month | weekday, start/end/next_run date, status ACTIVE|PAUSED|ENDED, created_by = preparer, version); `recurring_occurrence` (template, occurrence_date, voucher? ON DELETE SET NULL, status CREATED|FAILED, error) UNIQUE (template, date) and UNIQUE (voucher).
- `voucher.approved_fingerprint`, `voucher.recurring_template_id`; `attachment.taken_at`.
- CHECK `voucher_approval_sod` (approved by someone other than the creator; only imported opening balances exempt); trigger `voucher_import_provenance` (import batch set only at creation, only on an opening balance from an APPROVED batch, never changed, approved only by the batch approver); unique `voucher_import_batch_unique`; trigger `voucher_approval_freeze` (money details frozen while pending/approved); trigger `attachment_entry_guard` (an entry's documents are kept once it is no longer a draft); SECURITY DEFINER `recurring_due(date)` for the worker.

## Phase 2 Package 4 implementation note (2026-12-11)
Migration `20261213120000_phase2_rojmel_day_close_cash_custody` (ADR-0037, ADR-0040):
- `account.custodian_membership_id` → `membership` (RESTRICT): CHECK `account_custodian_cash_only` (cash group, not a group account); unique `account_custodian_unique` (organization, custodian); trigger `account_custodian_guard` (same-organization member; never changed).
- `cash_day_close` (organization, account, close_date, status SUBMITTED|REVIEWED|REOPENED, expected/counted/difference NUMERIC(18,2), ledger_fingerprint, explanation?, notes?, submitted/reviewed/reopened by+at, review_note?, reopen_reason?): RLS `tenant_isolation`; no DELETE grant and `keep_master_record` trigger; CHECKs difference = counted − expected, counted ≥ 0, explained difference, reviewer ≠ submitter, state consistency; partial unique (organization, account, close_date) WHERE status <> 'REOPENED'; trigger `cash_day_close_guard` (cash non-group account at insert, starts SUBMITTED; counted figures frozen; only SUBMITTED → REVIEWED/REOPENED, REVIEWED → REOPENED; REOPENED and reviews immutable).
- Permissions `rojmel.read`, `cash.close`, `cash.close.review` granted to existing system roles (supervisor: read + count; accountant/owner/super admin: all three).
- Migrations `20261213130000_phase2_cash_count_never_posts` and `20261213140000_phase2_cash_count_guard_hardening` (N9): table `guard_tx (xid xid8, kind cash_count|posting)` — RLS on, no grants to the app role, written only by SECURITY DEFINER triggers; `cash_day_close_mark_tx` marks a count's transaction, `cash_day_close_no_posting` refuses a count in a transaction that made entries, `journal_entry_no_cash_count`, `journal_line_no_cash_count`, `voucher_no_cash_count` refuse entries in a count's transaction (and mark theirs). `verify:db` checks the triggers and the app role's lack of access.

## Phase 2 Package 5 implementation note (2026-12-11)
Migration `20261214120000_phase2_offline_sync` (ADR-0041), hand-written (Prisma's diff also proposes dropping the N9 table `guard_tx`, which is not in the Prisma schema — never apply that):
- `attachment.client_key UUID NULL` with `UNIQUE (organization_id, client_key)`: the upload id chosen by the browser queue; a repeated upload with it returns the same file (only to the person who uploaded it).
- `voucher.client_fingerprint TEXT NULL`: SHA-256 of the first offline submission under a `client_key` (kind, payload, photo set). A resend must match it, otherwise `voucher_key_conflict`. Written once, in the transaction that creates the draft. Online entries leave it NULL (their resends are checked by kind, as before).
- No new table, no RLS change: both columns sit on tables already under `tenant_isolation`; `verify:db` coverage is unchanged (39 tables).

## DB-level safeguards (raw SQL migrations)
1. `journal_line` CHECK: non-negative, exactly one side non-zero.
2. Deferred constraint trigger `trg_entry_balanced`: per `entry_id`, `SUM(debit) = SUM(credit)` and ≥ 2 lines.
3. Trigger `trg_period_lock`: reject insert into `journal_entry` when its period/fiscal year is locked.
4. Trigger `trg_ledger_immutable`: reject UPDATE/DELETE on `journal_entry` (except `status` POSTED→REVERSED) and on `journal_line` (except reconciliation column).
5. Trigger `trg_site_closed`: reject journal lines tagged with a `CLOSED` site unless the entry is flagged as a closure adjustment.
6. `stock_balance` CHECK `qty >= 0` (configurable: allow negative only if company setting says so).
7. `audit_log`: app role has `INSERT, SELECT` only.
8. `trg_pnl_guard`: an entry with `affectsPnL = false` may not contain lines on INCOME/EXPENSE accounts (owner, transfer, loan intents).
9. `trg_book_consistency`: all lines of an entry belong to accounts of the entry's book.
10. `trg_policy_lock`: `PolicySetting` rows with `lockedAt` cannot be updated or deleted.
11. `audit_log` hash chain: `hash = sha256(prevHash || row)`, verified by a nightly job.
12. Indexes for reports: `journal_line(account_id, site_id)`, `journal_line(site_id, cost_head_id)`, `journal_entry(date)`, `attendance(site_id, date)`, partial index on unreconciled bank lines.

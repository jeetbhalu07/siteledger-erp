# 04 — Entity Relationship Diagram

Split into domain views for readability. Field-level detail is in doc 05.

## 4.1 Core, security & ledger
```mermaid
erDiagram
    User ||--o{ UserRole : has
    Role ||--o{ UserRole : ""
    Role ||--o{ RolePermission : grants
    User ||--o{ UserSiteAccess : "scoped to"
    Site ||--o{ UserSiteAccess : ""
    User ||--o{ AuditLog : performs

    FiscalYear ||--o{ AccountingPeriod : contains
    Account ||--o{ Account : "parent of"
    Account ||--o{ JournalLine : posted
    JournalEntry ||--|{ JournalLine : "has ≥2"
    JournalLine }o--o| Site : "dimension"
    JournalLine }o--o| Party : "sub-ledger"
    JournalLine }o--o| CostHead : "dimension"
    JournalEntry }o--|| AccountingPeriod : "in"
    JournalEntry }o--o| JournalEntry : "reverses"
    Account ||--o| BankAccount : "is"
    BankAccount ||--o{ BankStatementLine : imports
    BankStatementLine }o--o{ JournalLine : "reconciled with"
    TaxRate ||--o{ JournalLine : ""
    Attachment }o--|| JournalEntry : "polymorphic owner"
```

## 4.2 Sites, CRM, clients
```mermaid
erDiagram
    Party ||--o{ Lead : "client of"
    Lead ||--o{ FollowUp : has
    Lead ||--o{ Quotation : has
    Quotation ||--|{ QuotationItem : has
    Quotation ||--o| Contract : "accepted into"
    Contract ||--|| Site : "for"
    Party ||--o{ Site : "client"
    Site ||--o{ Milestone : has
    Site ||--o{ ChangeOrder : has
    Site ||--o{ SiteBudgetLine : "budget per"
    CostHead ||--o{ SiteBudgetLine : ""
    Site ||--o{ SiteDocument : has
    Contract ||--o{ PaymentMilestone : schedule
    Site ||--o{ ClientInvoice : billed
    ClientInvoice ||--|{ ClientInvoiceItem : has
    ClientInvoice ||--|| JournalEntry : posts
    ClientReceipt ||--|| JournalEntry : posts
    ClientReceipt ||--o{ ReceiptAllocation : "applied to"
    ReceiptAllocation }o--|| ClientInvoice : ""
    Site ||--o| SiteClosure : "closed by"
```

## 4.3 Labour
```mermaid
erDiagram
    Party ||--o| Worker : "is (type=WORKER)"
    Worker }o--o| Party : "labour contractor"
    Worker ||--o{ WageRateHistory : has
    Worker ||--o{ Attendance : marks
    Site ||--o{ Attendance : at
    Attendance }o--o| WageRun : "accrued in"
    WageRun ||--|| JournalEntry : posts
    Worker ||--o{ LabourAdvance : receives
    LabourAdvance ||--|| JournalEntry : posts
    Worker ||--o{ WagePayment : receives
    WagePayment ||--|| JournalEntry : posts
```

## 4.4 Rojmel, owner, vendors, inventory, machinery
```mermaid
erDiagram
    RojmelEntry ||--o| JournalEntry : "posts when approved"
    RojmelEntry }o--|| ExpenseCategory : ""
    ExpenseCategory }o--|| Account : "maps to"
    RojmelEntry }o--o| Site : ""
    RojmelEntry ||--o{ ApprovalStep : has
    RecurringTemplate ||--o{ RojmelEntry : generates
    CashAccountDayClose }o--|| Account : "for cash/bank"

    OwnerTransaction ||--|| JournalEntry : posts
    OwnerTransaction }o--|| Party : "owner"

    Party ||--o{ VendorAgreement : "supplier/contractor"
    Party ||--o{ VendorBill : issues
    VendorBill ||--|{ VendorBillItem : has
    VendorBill ||--|| JournalEntry : posts
    VendorPayment ||--o{ PaymentAllocation : "applied to"
    PaymentAllocation }o--|| VendorBill : ""

    Material ||--o{ VendorBillItem : ""
    Material ||--o{ StockMove : ""
    StockLocation ||--o{ StockMove : "from/to"
    Site ||--o| StockLocation : "has store"
    StockMove ||--o| JournalEntry : posts
    Material ||--o{ StockBalance : "per location"

    Equipment ||--o{ EquipmentAllocation : ""
    Site ||--o{ EquipmentAllocation : ""
    Equipment ||--o{ EquipmentCost : "rent/fuel/repair"
    EquipmentCost ||--|| JournalEntry : posts
```

## 4.5 Configuration, owners & books (v2)
```mermaid
erDiagram
    Company ||--o{ PolicySetting : "effective-dated policies"
    Company ||--o{ Owner : "1..n owners"
    Owner ||--|| Party : "is"
    Owner |o--o| User : "logs in as"
    Company ||--|| Book : "BUSINESS book"
    Owner ||--o| Book : "OWNER_PERSONAL book (optional)"
    Book ||--o{ Account : contains
    Book ||--o{ AccountRoleMap : "role → account"
    Book ||--o{ JournalEntry : contains
    JournalEntry |o--o| JournalEntry : "linked mirror (business ↔ personal)"
    Owner ||--o{ OwnerTransaction : records
    OwnerTransaction ||--o| JournalEntry : "business entry"
    OwnerTransaction ||--o| JournalEntry : "personal entry"
    WageRuleSet ||--o{ WageRuleAssignment : "assigned at company/site/category/worker"
    Worker ||--o{ WageRate : "rate history (type + rate)"
    Party ||--o| LabourContractorTerms : "thekedar terms"
    Site ||--o{ PieceWorkEntry : ""
    Site ||--o{ SiteProgress : ""
    Site ||--o{ WipAdjustment : "only if WIP accrual policy on"
```

# 06 — Module Dependency Map

```mermaid
graph TD
  core[core: users, roles, audit, settings, FY, numbering, files]
  ledger[ledger: CoA, posting engine, vouchers, bank rec, period lock]
  parties[parties: party master]
  sites[sites: sites, milestones, change orders]
  rojmel[rojmel: daily register, approvals, recurring, day close]
  owner[owner: owner transactions, loans]
  labour[labour: workers, attendance, wages, advances]
  inventory[inventory: materials, stock moves, valuation]
  vendors[vendors: agreements, bills, payments, TDS]
  crm[crm: leads, quotes, contracts, invoices, receipts]
  machinery[machinery: equipment, allocation, costs]
  reports[reports: P&L engine, allocation, exports]
  dashboard[dashboard]
  closure[site closure]

  ledger --> core
  parties --> core
  sites --> parties
  sites --> ledger
  rojmel --> ledger
  rojmel --> sites
  rojmel --> parties
  owner --> ledger
  owner --> rojmel
  labour --> ledger
  labour --> sites
  labour --> parties
  inventory --> ledger
  inventory --> sites
  vendors --> ledger
  vendors --> parties
  vendors --> inventory
  crm --> ledger
  crm --> sites
  crm --> parties
  machinery --> ledger
  machinery --> sites
  machinery --> vendors
  reports --> ledger
  reports --> sites
  reports --> labour
  reports --> inventory
  dashboard --> reports
  closure --> reports
  closure --> inventory
  closure --> crm
  closure --> vendors
  closure --> labour
```

## Rules
- Arrows mean "may call the exported service API of". No cycles allowed (CI check with `madge --circular`).
- `ledger` knows nothing about business documents; documents pass a `PostingRequest` (lines + source reference).
- `reports` is read-only; it never writes except export logs.

## Build order (drives doc 13)
1. core → ledger → parties → sites
2. rojmel → owner (they produce most daily entries; earliest value)
3. labour
4. vendors + inventory (together; bills feed stock)
5. crm (invoices/receipts)
6. machinery
7. reports, dashboard, closure (reports start in phase 2 and grow each phase)

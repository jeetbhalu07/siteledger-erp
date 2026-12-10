import type { LegalStructure as AnyLegalStructure } from "@/generated/prisma/enums";

/** A decided legal structure. UNDECIDED never selects a template. */
export type LegalStructure = Exclude<AnyLegalStructure, "UNDECIDED">;
import { ACCOUNT_GROUPS, type AccountGroupKey } from "./groups";

/**
 * Draft chart-of-accounts templates per legal structure (doc 08 §2).
 * STATUS: DRAFT — PENDING CA REVIEW. Not an approved chart for any business. An organization can provision a
 * template to review it, but accounting can be activated only after its CA approval is recorded (gate G1).
 * Codes and names are editable after provisioning; roles are what posting templates use.
 */
export const TEMPLATE_VERSION = "v1";
export const TEMPLATE_STATUS = "DRAFT_PENDING_CA_REVIEW" as const;

export type OwnerAccountKind = "CAPITAL" | "CURRENT" | "DRAWINGS" | "LOAN";
export type TemplateCondition = "GST_REGULAR" | "GST_COMPOSITION";

export type TemplateAccount = {
  code: string;
  name: string;
  nameGu: string;
  group: AccountGroupKey;
  isGroup?: boolean;
  parent?: string;
  /** Posting role resolved through AccountRoleMap. */
  role?: string;
  /** Optional accounts are offered in review; not every business needs them. */
  optional?: boolean;
  /** Created only when the organization's GST registration matches. */
  when?: TemplateCondition;
  /** System accounts keep their code and cannot be deleted. */
  system?: boolean;
  description?: string;
};

/** One account per owner, generated from the owner register. */
export type OwnerAccountPattern = {
  kind: OwnerAccountKind;
  codePrefix: string;
  name: string; // "{owner}" is replaced
  nameGu: string;
  group: AccountGroupKey;
  parent: string;
  optional?: boolean;
};

export type ChartTemplate = {
  key: string;
  version: string;
  status: typeof TEMPLATE_STATUS;
  legalStructure: LegalStructure;
  accounts: TemplateAccount[];
  ownerAccounts: OwnerAccountPattern[];
};

const H = (code: string, name: string, nameGu: string, group: AccountGroupKey): TemplateAccount => ({ code, name, nameGu, group, isGroup: true, system: true });

const COMMON: TemplateAccount[] = [
  H("1100", "Cash in hand", "હાથ પર રોકડ", "cash"),
  { code: "1101", name: "Cash – office", nameGu: "રોકડ – ઓફિસ", group: "cash", parent: "1100", role: "CASH_DEFAULT", system: true },
  H("1200", "Bank accounts", "બેંક ખાતાં", "bank"),
  H("1300", "Receivables", "લેવાપાત્ર રકમ", "receivable"),
  { code: "1301", name: "Receivable from clients", nameGu: "ગ્રાહકો પાસેથી લેવાના", group: "receivable", parent: "1300", role: "TRADE_RECEIVABLE", system: true },
  { code: "1302", name: "Retention receivable", nameGu: "રોકી રાખેલી રકમ (રિટેન્શન)", group: "receivable", parent: "1300", role: "RETENTION_RECEIVABLE", optional: true },
  H("1400", "Material inventory", "માલનો સ્ટોક", "material_inventory"),
  { code: "1401", name: "Inventory – materials", nameGu: "સ્ટોક – માલસામાન", group: "material_inventory", parent: "1400", role: "INVENTORY", optional: true },
  H("1450", "Work in progress", "ચાલુ કામ", "work_in_progress"),
  { code: "1451", name: "Unbilled work (contract asset)", nameGu: "બિલ ન થયેલું કામ", group: "work_in_progress", parent: "1450", role: "UNBILLED_REVENUE", optional: true,
    description: "Used only if the CA approves period-end WIP accrual (gate G2)." },
  H("1500", "Fixed assets", "સ્થિર મિલકત", "fixed_assets"),
  { code: "1501", name: "Plant and machinery", nameGu: "પ્લાન્ટ અને મશીનરી", group: "fixed_assets", parent: "1500", optional: true },
  { code: "1502", name: "Vehicles", nameGu: "વાહનો", group: "fixed_assets", parent: "1500", optional: true },
  { code: "1503", name: "Furniture and office equipment", nameGu: "ફર્નિચર અને ઓફિસ સાધનો", group: "fixed_assets", parent: "1500", optional: true },
  H("1600", "Labour advances", "મજૂરોને આપેલ ઉપાડ", "labour_advances"),
  { code: "1601", name: "Advances to workers and labour contractors", nameGu: "મજૂરો અને ઠેકેદારોને ઉપાડ", group: "labour_advances", parent: "1600", role: "ADVANCE_LABOUR", system: true },
  H("1650", "Supplier advances", "સપ્લાયરોને આપેલ એડવાન્સ", "supplier_advances"),
  { code: "1651", name: "Advances to suppliers", nameGu: "સપ્લાયરોને એડવાન્સ", group: "supplier_advances", parent: "1650", role: "ADVANCE_VENDOR", system: true },
  H("1700", "Tax assets", "ટેક્સ સંબંધિત મિલકત", "tax_assets"),
  { code: "1701", name: "GST input – CGST", nameGu: "GST ઇનપુટ – CGST", group: "tax_assets", parent: "1700", role: "GST_INPUT_CGST", when: "GST_REGULAR", system: true },
  { code: "1702", name: "GST input – SGST", nameGu: "GST ઇનપુટ – SGST", group: "tax_assets", parent: "1700", role: "GST_INPUT_SGST", when: "GST_REGULAR", system: true },
  { code: "1703", name: "GST input – IGST", nameGu: "GST ઇનપુટ – IGST", group: "tax_assets", parent: "1700", role: "GST_INPUT_IGST", when: "GST_REGULAR", system: true },
  { code: "1711", name: "TDS receivable", nameGu: "TDS લેવાનો", group: "tax_assets", parent: "1700", role: "TDS_RECEIVABLE", optional: true },
  H("1800", "Other assets", "અન્ય મિલકત", "other_assets"),
  { code: "1801", name: "Deposits", nameGu: "ડિપોઝિટ", group: "other_assets", parent: "1800", optional: true },
  H("2100", "Payables", "ચૂકવવાપાત્ર રકમ", "payable"),
  { code: "2101", name: "Payable to suppliers", nameGu: "સપ્લાયરોને ચૂકવવાના", group: "payable", parent: "2100", role: "TRADE_PAYABLE", system: true },
  { code: "2102", name: "Payable to sub-contractors and labour contractors", nameGu: "પેટા-કોન્ટ્રાક્ટર અને ઠેકેદારોને ચૂકવવાના", group: "payable", parent: "2100", role: "CONTRACTOR_PAYABLE", system: true },
  { code: "2103", name: "Wages payable", nameGu: "ચૂકવવાની બાકી મજૂરી", group: "payable", parent: "2100", role: "WAGES_PAYABLE", system: true },
  H("2200", "Client advances", "ગ્રાહકો પાસેથી મળેલ એડવાન્સ", "client_advances"),
  { code: "2201", name: "Advances from clients", nameGu: "ગ્રાહકો પાસેથી એડવાન્સ", group: "client_advances", parent: "2200", role: "CLIENT_ADVANCE", system: true },
  H("2300", "Tax liabilities", "ટેક્સ સંબંધિત ચૂકવણી", "tax_liabilities"),
  { code: "2301", name: "GST output – CGST", nameGu: "GST આઉટપુટ – CGST", group: "tax_liabilities", parent: "2300", role: "GST_OUTPUT_CGST", when: "GST_REGULAR", system: true },
  { code: "2302", name: "GST output – SGST", nameGu: "GST આઉટપુટ – SGST", group: "tax_liabilities", parent: "2300", role: "GST_OUTPUT_SGST", when: "GST_REGULAR", system: true },
  { code: "2303", name: "GST output – IGST", nameGu: "GST આઉટપુટ – IGST", group: "tax_liabilities", parent: "2300", role: "GST_OUTPUT_IGST", when: "GST_REGULAR", system: true },
  { code: "2311", name: "GST payable – composition", nameGu: "GST ચૂકવવાનો – કમ્પોઝિશન", group: "tax_liabilities", parent: "2300", role: "GST_COMPOSITION_PAYABLE", when: "GST_COMPOSITION", system: true },
  { code: "2321", name: "TDS payable", nameGu: "TDS ચૂકવવાનો", group: "tax_liabilities", parent: "2300", role: "TDS_PAYABLE", optional: true },
  H("2400", "Loans", "લોન", "loans"),
  { code: "2401", name: "Loans from banks and NBFCs", nameGu: "બેંક / NBFC લોન", group: "loans", parent: "2400", optional: true },
  H("2500", "Other liabilities", "અન્ય ચૂકવણી", "other_liabilities"),
  { code: "2501", name: "Expenses payable", nameGu: "ચૂકવવાના બાકી ખર્ચ", group: "other_liabilities", parent: "2500", role: "EXPENSES_PAYABLE", system: true },
  H("4100", "Construction revenue", "બાંધકામની આવક", "construction_revenue"),
  { code: "4101", name: "Contract revenue", nameGu: "કોન્ટ્રાક્ટની આવક", group: "construction_revenue", parent: "4100", role: "CONTRACT_REVENUE", system: true },
  { code: "4102", name: "Additional work (change orders)", nameGu: "વધારાના કામની આવક", group: "construction_revenue", parent: "4100", role: "CHANGE_ORDER_REVENUE", optional: true },
  H("4200", "Other income", "અન્ય આવક", "other_income"),
  { code: "4201", name: "Other income", nameGu: "અન્ય આવક", group: "other_income", parent: "4200", role: "OTHER_INCOME", system: true },
  H("5100", "Direct site expenses", "સાઇટના સીધા ખર્ચ", "direct_site_expense"),
  { code: "5101", name: "Material consumed", nameGu: "વપરાયેલો માલ", group: "direct_site_expense", parent: "5100", role: "MATERIAL_CONSUMED", system: true },
  { code: "5102", name: "Sub-contract work", nameGu: "પેટા-કોન્ટ્રાક્ટ કામ", group: "direct_site_expense", parent: "5100", role: "SUBCONTRACT", system: true },
  { code: "5103", name: "Site miscellaneous", nameGu: "સાઇટ પરચૂરણ ખર્ચ", group: "direct_site_expense", parent: "5100", role: "SITE_MISC", system: true },
  H("5200", "Labour expenses", "મજૂરી ખર્ચ", "labour_expense"),
  { code: "5201", name: "Labour – direct", nameGu: "મજૂરી – સીધા મજૂરો", group: "labour_expense", parent: "5200", role: "LABOUR_DIRECT", system: true },
  { code: "5202", name: "Labour – contractor supplied", nameGu: "મજૂરી – ઠેકેદાર મારફત", group: "labour_expense", parent: "5200", role: "LABOUR_THEKEDAR", system: true },
  H("5300", "Machinery expenses", "મશીનરી ખર્ચ", "machinery_expense"),
  { code: "5301", name: "Machinery hire, fuel and repairs", nameGu: "મશીન ભાડું, ઇંધણ અને રિપેર", group: "machinery_expense", parent: "5300", role: "MACHINERY", system: true },
  H("5400", "Transportation expenses", "વાહનવ્યવહાર ખર્ચ", "transport_expense"),
  { code: "5401", name: "Transport and freight", nameGu: "ભાડું અને વાહનવ્યવહાર", group: "transport_expense", parent: "5400", role: "TRANSPORT", system: true },
  H("6100", "Administrative overhead", "વહીવટી ખર્ચ", "admin_overhead"),
  { code: "6101", name: "Office rent", nameGu: "ઓફિસ ભાડું", group: "admin_overhead", parent: "6100", optional: true },
  { code: "6102", name: "Office salaries", nameGu: "ઓફિસ પગાર", group: "admin_overhead", parent: "6100", optional: true },
  { code: "6103", name: "Office expenses", nameGu: "ઓફિસ ખર્ચ", group: "admin_overhead", parent: "6100", role: "OFFICE_EXPENSE", system: true },
  { code: "6104", name: "Vehicle running", nameGu: "વાહન ખર્ચ", group: "admin_overhead", parent: "6100", optional: true },
  { code: "6105", name: "Travel and food", nameGu: "મુસાફરી અને જમવાનો ખર્ચ", group: "admin_overhead", parent: "6100", optional: true },
  { code: "6106", name: "Professional fees", nameGu: "વ્યવસાયિક ફી", group: "admin_overhead", parent: "6100", optional: true },
  { code: "6107", name: "Bank charges", nameGu: "બેંક ચાર્જ", group: "admin_overhead", parent: "6100", role: "BANK_CHARGES", system: true },
  { code: "6108", name: "Interest", nameGu: "વ્યાજ", group: "admin_overhead", parent: "6100", optional: true },
  { code: "6109", name: "Depreciation", nameGu: "ઘસારો", group: "admin_overhead", parent: "6100", optional: true },
  { code: "6199", name: "Miscellaneous expenses", nameGu: "પરચૂરણ ખર્ચ", group: "admin_overhead", parent: "6100", system: true },
];

const EQUITY_HEADER = H("3100", "Owner funding", "માલિકનું રોકાણ", "owner_funding");
const OWNER_LIAB_HEADER = H("2600", "Amounts payable to owners", "માલિકોને ચૂકવવાપાત્ર", "owner_funding_liability");

function template(legalStructure: LegalStructure, extra: TemplateAccount[], ownerAccounts: OwnerAccountPattern[]): ChartTemplate {
  return {
    key: legalStructure, version: TEMPLATE_VERSION, status: TEMPLATE_STATUS, legalStructure,
    accounts: [...COMMON, ...extra], ownerAccounts,
  };
}

/** Owner equity section by legal structure (doc 08 §2 table). Not interchangeable: each structure has its own accounts. */
export const CHART_TEMPLATES: Record<LegalStructure, ChartTemplate> = {
  PROPRIETORSHIP: template("PROPRIETORSHIP", [EQUITY_HEADER, OWNER_LIAB_HEADER], [
    { kind: "CAPITAL", codePrefix: "31", name: "Proprietor's capital – {owner}", nameGu: "માલિકની મૂડી – {owner}", group: "owner_funding", parent: "3100" },
    { kind: "CURRENT", codePrefix: "32", name: "Proprietor's current account – {owner}", nameGu: "માલિકનું ચાલુ ખાતું – {owner}", group: "owner_funding", parent: "3100" },
    { kind: "DRAWINGS", codePrefix: "33", name: "Drawings – {owner}", nameGu: "માલિકનો ઉપાડ – {owner}", group: "owner_funding", parent: "3100" },
    { kind: "LOAN", codePrefix: "26", name: "Loan from proprietor – {owner}", nameGu: "માલિક પાસેથી લોન – {owner}", group: "owner_funding_liability", parent: "2600", optional: true },
  ]),
  PARTNERSHIP: template("PARTNERSHIP", [EQUITY_HEADER, OWNER_LIAB_HEADER], [
    { kind: "CAPITAL", codePrefix: "31", name: "Partner's capital – {owner}", nameGu: "ભાગીદારની મૂડી – {owner}", group: "owner_funding", parent: "3100" },
    { kind: "CURRENT", codePrefix: "32", name: "Partner's current account – {owner}", nameGu: "ભાગીદારનું ચાલુ ખાતું – {owner}", group: "owner_funding", parent: "3100" },
    { kind: "DRAWINGS", codePrefix: "33", name: "Partner's drawings – {owner}", nameGu: "ભાગીદારનો ઉપાડ – {owner}", group: "owner_funding", parent: "3100" },
    { kind: "LOAN", codePrefix: "26", name: "Loan from partner – {owner}", nameGu: "ભાગીદાર પાસેથી લોન – {owner}", group: "owner_funding_liability", parent: "2600", optional: true },
  ]),
  LLP: template("LLP", [EQUITY_HEADER, OWNER_LIAB_HEADER], [
    { kind: "CAPITAL", codePrefix: "31", name: "Partner's contribution – {owner}", nameGu: "ભાગીદારનું યોગદાન – {owner}", group: "owner_funding", parent: "3100" },
    { kind: "CURRENT", codePrefix: "32", name: "Partner's current account – {owner}", nameGu: "ભાગીદારનું ચાલુ ખાતું – {owner}", group: "owner_funding", parent: "3100" },
    { kind: "DRAWINGS", codePrefix: "33", name: "Partner's drawings – {owner}", nameGu: "ભાગીદારનો ઉપાડ – {owner}", group: "owner_funding", parent: "3100" },
    { kind: "LOAN", codePrefix: "26", name: "Loan from partner – {owner}", nameGu: "ભાગીદાર પાસેથી લોન – {owner}", group: "owner_funding_liability", parent: "2600", optional: true },
  ]),
  // Pvt Ltd: share capital changes only through allotment (advanced); no drawings; director money is a liability (CA, s.185/deposit rules).
  PRIVATE_LIMITED: template("PRIVATE_LIMITED", [
    EQUITY_HEADER,
    { code: "3101", name: "Share capital", nameGu: "શેર મૂડી", group: "owner_funding", parent: "3100", role: "SHARE_CAPITAL", system: true },
    { code: "3102", name: "Reserves and surplus", nameGu: "અનામત અને વધારો", group: "owner_funding", parent: "3100", role: "RESERVES", system: true },
    OWNER_LIAB_HEADER,
  ], [
    { kind: "CURRENT", codePrefix: "26", name: "Payable to director – {owner}", nameGu: "ડિરેક્ટરને ચૂકવવાપાત્ર – {owner}", group: "owner_funding_liability", parent: "2600" },
    { kind: "LOAN", codePrefix: "27", name: "Unsecured loan from director – {owner}", nameGu: "ડિરેક્ટર પાસેથી લોન – {owner}", group: "owner_funding_liability", parent: "2600", optional: true },
  ]),
};

/** Accounts of a template that apply to an organization (GST condition + chosen optional accounts). */
export function applicableAccounts(t: ChartTemplate, opts: { gst: "NONE" | "REGULAR" | "COMPOSITION"; includeOptional: ReadonlySet<string> }): TemplateAccount[] {
  return t.accounts.filter((a) => {
    if (a.when === "GST_REGULAR" && opts.gst !== "REGULAR") return false;
    if (a.when === "GST_COMPOSITION" && opts.gst !== "COMPOSITION") return false;
    if (a.optional && !opts.includeOptional.has(a.code)) return false;
    return true;
  });
}

export function templateIntegrityErrors(t: ChartTemplate): string[] {
  const errors: string[] = [];
  const codes = new Map(t.accounts.map((a) => [a.code, a]));
  if (codes.size !== t.accounts.length) errors.push("duplicate code");
  const roles = t.accounts.filter((a) => a.role).map((a) => a.role!);
  if (new Set(roles).size !== roles.length) errors.push("duplicate role");
  for (const a of t.accounts) {
    if (a.parent) {
      const p = codes.get(a.parent);
      if (!p) errors.push(`${a.code}: missing parent ${a.parent}`);
      else if (!p.isGroup || ACCOUNT_GROUPS[p.group].cls !== ACCOUNT_GROUPS[a.group].cls) errors.push(`${a.code}: parent ${a.parent} is not a group of the same class`);
    }
    if (a.isGroup && a.role) errors.push(`${a.code}: group with a role`);
  }
  for (const o of t.ownerAccounts) {
    const p = codes.get(o.parent);
    if (!p || ACCOUNT_GROUPS[p.group].cls !== ACCOUNT_GROUPS[o.group].cls) errors.push(`owner ${o.kind}: bad parent`);
  }
  return errors;
}

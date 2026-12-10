import type { CategoryDirection, CostHeadKind } from "./schemas";

/**
 * Starter lists (ADR-0034). Offered to the user, never created silently. Everything created from them is a DRAFT
 * category: its mapping (through the chart's account roles — never account codes) must be approved before use.
 * Names are suggestions and can be changed.
 */
export const STARTER_COST_HEADS: readonly { code: string; kind: CostHeadKind; name: string; nameGu: string }[] = [
  { code: "LAB", kind: "LABOUR", name: "Labour", nameGu: "મજૂરી" },
  { code: "MAT", kind: "MATERIAL", name: "Material", nameGu: "માલસામાન" },
  { code: "SUB", kind: "SUBCONTRACT", name: "Sub-contract work", nameGu: "પેટા-કોન્ટ્રાક્ટ કામ" },
  { code: "MAC", kind: "MACHINERY", name: "Machinery and fuel", nameGu: "મશીન અને ઇંધણ" },
  { code: "TRN", kind: "TRANSPORT", name: "Transport", nameGu: "વાહનવ્યવહાર" },
  { code: "SITE", kind: "OTHER_DIRECT", name: "Other site expenses", nameGu: "સાઇટના અન્ય ખર્ચ" },
  { code: "OVH", kind: "OVERHEAD", name: "Office overheads", nameGu: "ઓફિસ ખર્ચ" },
];

export type StarterCategory = {
  key: string; name: string; nameGu: string; direction: CategoryDirection;
  /** Account role in the chart template (resolved through AccountRoleMap). */
  role: string; costHead: string | null; requiresSite: boolean; restricted: boolean;
};

export const STARTER_CATEGORIES: readonly StarterCategory[] = [
  { key: "material", name: "Material", nameGu: "માલસામાન", direction: "OUT", role: "MATERIAL_CONSUMED", costHead: "MAT", requiresSite: true, restricted: false },
  { key: "labour", name: "Labour wages", nameGu: "મજૂરી", direction: "OUT", role: "LABOUR_DIRECT", costHead: "LAB", requiresSite: true, restricted: false },
  { key: "labour_contractor", name: "Labour contractor", nameGu: "ઠેકેદાર મારફત મજૂરી", direction: "OUT", role: "LABOUR_THEKEDAR", costHead: "LAB", requiresSite: true, restricted: false },
  { key: "subcontract", name: "Sub-contract work", nameGu: "પેટા-કોન્ટ્રાક્ટ કામ", direction: "OUT", role: "SUBCONTRACT", costHead: "SUB", requiresSite: true, restricted: false },
  { key: "transport", name: "Transport", nameGu: "વાહન ભાડું", direction: "OUT", role: "TRANSPORT", costHead: "TRN", requiresSite: true, restricted: false },
  { key: "machinery", name: "Machinery hire", nameGu: "મશીન ભાડું", direction: "OUT", role: "MACHINERY", costHead: "MAC", requiresSite: true, restricted: false },
  { key: "fuel", name: "Fuel", nameGu: "ઇંધણ", direction: "OUT", role: "MACHINERY", costHead: "MAC", requiresSite: true, restricted: false },
  { key: "site_utilities", name: "Site water and electricity", nameGu: "સાઇટ પાણી અને વીજળી", direction: "OUT", role: "SITE_MISC", costHead: "SITE", requiresSite: true, restricted: false },
  { key: "site_admin", name: "Site administration", nameGu: "સાઇટ વહીવટ", direction: "OUT", role: "SITE_MISC", costHead: "SITE", requiresSite: true, restricted: false },
  { key: "site_misc", name: "Site miscellaneous", nameGu: "સાઇટ પરચૂરણ", direction: "OUT", role: "SITE_MISC", costHead: "SITE", requiresSite: true, restricted: false },
  { key: "office", name: "Office expenses", nameGu: "ઓફિસ ખર્ચ", direction: "OUT", role: "OFFICE_EXPENSE", costHead: "OVH", requiresSite: false, restricted: true },
  { key: "professional", name: "Professional services", nameGu: "વ્યવસાયિક સેવાઓ", direction: "OUT", role: "OFFICE_EXPENSE", costHead: "OVH", requiresSite: false, restricted: true },
  { key: "bank_charges", name: "Bank charges", nameGu: "બેંક ચાર્જ", direction: "OUT", role: "BANK_CHARGES", costHead: "OVH", requiresSite: false, restricted: true },
  { key: "client_advance", name: "Advance from client", nameGu: "ગ્રાહક પાસેથી એડવાન્સ", direction: "IN", role: "CLIENT_ADVANCE", costHead: null, requiresSite: true, restricted: true },
  { key: "other_income", name: "Other income", nameGu: "અન્ય આવક", direction: "IN", role: "OTHER_INCOME", costHead: null, requiresSite: false, restricted: true },
];

import type { QuickEntryData } from "@/features/accounting/quick";

/**
 * What an own device keeps to show the entry form without a connection (ADR-0041): the choices only (categories,
 * sites, parties, cash and bank accounts this person may use). No recent entries, amounts, approval rules or balances.
 * Entries made from it are always drafts; the office checks them again when they are sent.
 */
export function snapshotOf(data: QuickEntryData): QuickEntryData {
  return {
    ...data,
    today: "",
    recent: [],
    repeat: null,
    needsApproval: false,
    approvalHints: { ...data.approvalHints, byPolicy: false, rules: [] },
    canFinish: false,
    canPost: false,
    canManageCategories: false,
    canAddParty: false,
    transferPrefill: { fromAccountId: null, toAccountId: null },
  };
}

/** Today in India (dd-MM-yyyy is only for display; the form keeps yyyy-MM-dd). */
export function istToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

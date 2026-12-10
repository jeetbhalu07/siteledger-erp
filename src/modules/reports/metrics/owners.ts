import "server-only";
import type { Tx } from "@/server/db";
import { money, moneyString, type Money } from "@/lib/money";

/**
 * Metric registry — owner-wise figures (foundation for the Phase 3 owner reports).
 * Every amount is read from posted lines of the BUSINESS book on the stakeholder's own role-mapped accounts.
 * Capital, current (reimbursements owed), drawings and loan stay separate; nothing is netted into one balance and
 * nothing is stored as an editable figure. Profit/loss allocation is reported as not configured until a policy exists.
 */
const KINDS = ["CAPITAL", "CURRENT", "DRAWINGS", "LOAN"] as const;
type Kind = (typeof KINDS)[number];

export type OwnerPosition = {
  ownerId: string; name: string; role: string; recordStatus: string;
  /** Credits to the capital account (money or assets brought in). */
  contributions: string;
  /** Expenses the owner paid personally (OWNER_PAID_EXPENSE entries credited to them). */
  ownerFundedExpenses: string;
  /** Reimbursements paid back to the owner. */
  reimbursementsReceived: string;
  /** Still owed to the owner on the current account (credit balance; negative = owner owes the business). */
  outstandingReimbursements: string;
  /** Approved withdrawals (debits to drawings). */
  withdrawals: string;
  capitalBalance: string;
  loanBalance: string;
  /** Not configured until a profit-allocation policy is approved. */
  profitAllocation: null;
  hasAccounts: boolean;
};

export async function ownerPositions(tx: Tx, orgId: string, opts: { asOf: string }): Promise<OwnerPosition[]> {
  const owners = await tx.businessOwner.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: "asc" } });
  const maps = await tx.accountRoleMap.findMany({ where: { organizationId: orgId, role: { startsWith: "OWNER_" }, book: { kind: "BUSINESS" } } });
  const accountOf = new Map<string, string>();
  for (const m of maps) accountOf.set(m.role, m.accountId);
  const ids = maps.map((m) => m.accountId);
  const lines = ids.length ? await tx.journalLine.findMany({
    where: { organizationId: orgId, accountId: { in: ids }, entry: { entryDate: { lte: new Date(`${opts.asOf}T00:00:00.000Z`) }, book: { kind: "BUSINESS" } } },
    select: { accountId: true, debit: true, credit: true, entry: { select: { intent: true } } },
  }) : [];
  return owners.map((o) => {
    const acc = Object.fromEntries(KINDS.map((k) => [k, accountOf.get(`OWNER_${k}:${o.id}`) ?? null])) as Record<Kind, string | null>;
    const z = () => money("0");
    const t = { contrib: z(), funded: z(), reimb: z(), current: z(), withdrawals: z(), capital: z(), loan: z() };
    const add = (m: Money, v: { toString(): string }) => m.plus(money(v.toString()));
    for (const l of lines) {
      const dr = money(l.debit.toString());
      const cr = money(l.credit.toString());
      if (l.accountId === acc.CAPITAL) { t.contrib = add(t.contrib, cr); t.capital = t.capital.plus(cr).minus(dr); }
      if (l.accountId === acc.CURRENT) {
        t.current = t.current.plus(cr).minus(dr);
        if (l.entry.intent === "OWNER_PAID_EXPENSE") t.funded = t.funded.plus(cr).minus(dr);
        if (l.entry.intent === "OWNER_REIMBURSE") t.reimb = t.reimb.plus(dr).minus(cr);
      }
      if (l.accountId === acc.DRAWINGS) t.withdrawals = t.withdrawals.plus(dr).minus(cr);
      if (l.accountId === acc.LOAN) t.loan = t.loan.plus(cr).minus(dr);
    }
    return {
      ownerId: o.id, name: o.name, role: o.role, recordStatus: o.recordStatus,
      contributions: moneyString(t.contrib), ownerFundedExpenses: moneyString(t.funded), reimbursementsReceived: moneyString(t.reimb),
      outstandingReimbursements: moneyString(t.current), withdrawals: moneyString(t.withdrawals),
      capitalBalance: moneyString(t.capital), loanBalance: moneyString(t.loan), profitAllocation: null,
      hasAccounts: Object.values(acc).some(Boolean),
    };
  });
}

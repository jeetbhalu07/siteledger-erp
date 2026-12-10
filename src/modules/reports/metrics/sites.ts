import "server-only";
import type { Tx } from "@/server/db";
import { Prisma } from "@/generated/prisma/client";
import { money, moneyString } from "@/lib/money";

/**
 * Metric registry — site metrics (doc 08 §8). Spending of a site by cost head, from POSTED journal lines of the
 * BUSINESS book only (reversals are posted entries too, so they net out). The cost head comes from the category of the
 * source entry; lines without one are reported as "not assigned" (costHeadId null). Expense lines only: advances,
 * payables and transfers are not spending. This is spending against the budget, not profit (Phase 7).
 */
export async function siteSpendByCostHead(tx: Tx, orgId: string, siteId: string, opts: { asOf: string }) {
  const rows = await tx.$queryRaw<{ cost_head_id: string | null; spent: Prisma.Decimal | null }[]>`
    SELECT c.cost_head_id, SUM(jl.debit - jl.credit) AS spent
    FROM journal_line jl
    JOIN journal_entry je ON je.organization_id = jl.organization_id AND je.id = jl.entry_id
    JOIN book b ON b.organization_id = je.organization_id AND b.id = je.book_id AND b.kind = 'BUSINESS'
    JOIN account a ON a.organization_id = jl.organization_id AND a.id = jl.account_id AND a.account_class = 'EXPENSE'
    LEFT JOIN voucher v ON v.organization_id = je.organization_id AND (v.journal_entry_id = je.id OR v.reversal_entry_id = je.id)
    LEFT JOIN entry_category c ON c.organization_id = v.organization_id AND c.id = v.category_id
    WHERE jl.organization_id = ${orgId}::uuid AND jl.site_id = ${siteId}::uuid AND je.entry_date <= ${opts.asOf}::date
    GROUP BY c.cost_head_id`;
  const byHead = new Map<string | null, string>(rows.map((r) => [r.cost_head_id, moneyString(r.spent == null ? "0" : r.spent.toString())]));
  const total = moneyString(rows.reduce((t, r) => t.plus(money(r.spent == null ? "0" : r.spent.toString())), money("0")));
  return { byHead, total };
}

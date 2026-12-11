import "server-only";
import type { Tx } from "@/server/db";
import { recordAudit } from "@/server/audit/service";
import { AppError } from "@/server/authz/errors";
import { ensureBusinessBook, type Actor } from "@/modules/ledger/service";
import { auditBase } from "@/modules/setup/service";

export type MoneyAccountInput =
  | { kind: "CASH"; name: string; nameGu: string | null; custodianMembershipId?: string | null }
  | { kind: "BANK"; name: string; nameGu: string | null; bankName: string; branch: string | null; bankKind: "SAVINGS" | "CURRENT" | "OVERDRAFT" | "CASH_CREDIT" | "OTHER"; accountLast4: string | null; ifsc: string | null };

/** Next free code under a group header (e.g. 1102, 1103 … under 1100). */
async function nextCode(tx: Tx, orgId: string, bookId: string, header: string) {
  const codes = (await tx.account.findMany({ where: { organizationId: orgId, bookId, code: { startsWith: header.slice(0, 2) } }, select: { code: true } })).map((a) => a.code);
  let n = Number(header) + 1;
  while (codes.includes(String(n))) n++;
  return String(n);
}

/** Adds a cash or bank account (a ledger account in the cash/bank group). Balances always come from postings. */
export async function createMoneyAccount(tx: Tx, actor: Actor, input: MoneyAccountInput) {
  const book = await ensureBusinessBook(tx, actor.orgId);
  const headerCode = input.kind === "CASH" ? "1100" : "1200";
  const groupKey = input.kind === "CASH" ? "cash" : "bank";
  const header = await tx.account.findFirst({ where: { organizationId: actor.orgId, bookId: book.id, groupKey, isGroup: true } });
  if (!header) throw new AppError("CONFLICT", "setup_issue_coa");
  const code = await nextCode(tx, actor.orgId, book.id, header.code || headerCode);
  const account = await tx.account.create({
    data: {
      organizationId: actor.orgId, bookId: book.id, code, name: input.name, nameGu: input.nameGu, accountClass: "ASSET", groupKey, parentId: header.id,
      custodianMembershipId: input.kind === "CASH" ? (input.custodianMembershipId ?? null) : null,
    },
  });
  if (input.kind === "BANK") {
    await tx.bankAccount.create({
      data: { organizationId: actor.orgId, accountId: account.id, bankName: input.bankName, branch: input.branch, kind: input.bankKind, accountLast4: input.accountLast4, ifsc: input.ifsc },
    });
  }
  await recordAudit(tx, { ...auditBase(actor), action: "cashbank.account.create", entity: "account", entityId: account.id,
    after: { kind: input.kind, code, name: input.name, ...(input.kind === "BANK" ? { bankName: input.bankName, accountLast4: input.accountLast4 } : { custodianMembershipId: input.custodianMembershipId ?? null }) } });
  return account;
}

export async function listMoneyAccounts(tx: Tx, orgId: string) {
  return tx.account.findMany({
    where: { organizationId: orgId, groupKey: { in: ["cash", "bank"] }, isGroup: false, book: { kind: "BUSINESS" } },
    include: { bank: true }, orderBy: { code: "asc" },
  });
}

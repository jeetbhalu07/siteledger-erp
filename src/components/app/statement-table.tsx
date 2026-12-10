import { getTranslations } from "next-intl/server";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatBusinessDate } from "@/lib/dates";
import { Amount, Balance } from "./amount";

type Statement = {
  opening: string; closing: string; totalDebit: string; totalCredit: string;
  lines: { entryId: string; entryDate: string; voucherNumber: string; narration: string | null; debit: string; credit: string; running: string }[];
};

/**
 * One account's statement (from the metric registry's accountStatement). Cash and bank accounts read as money in /
 * money out with a plain balance; other accounts (advanced view) use debit / credit with the balance's side.
 * The table scrolls sideways inside its own region on small screens.
 */
export async function StatementTable({ statement, inOut, from, to, caption }: { statement: Statement; inOut: boolean; from: string; to: string; caption?: string }) {
  const [t, ta] = await Promise.all([getTranslations("reports"), getTranslations("acct")]);
  const sides = inOut ? undefined : { DR: ta("dr"), CR: ta("cr") };
  return (
    <div className="overflow-x-auto rounded-lg border" role="region" aria-label={caption ?? t("statement")} tabIndex={0}>
      <Table className="min-w-[40rem]">
        {caption ? <caption className="px-3 pt-3 text-left text-sm font-medium">{caption}</caption> : null}
        <TableHeader>
          <TableRow>
            <TableHead>{t("colDate")}</TableHead>
            <TableHead>{t("colNumber")}</TableHead>
            <TableHead>{t("colNote")}</TableHead>
            <TableHead className="text-right">{inOut ? t("colIn") : ta("debit")}</TableHead>
            <TableHead className="text-right">{inOut ? t("colOut") : ta("credit")}</TableHead>
            <TableHead className="text-right">{t("colBalance")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow className="bg-muted/40">
            <TableCell className="whitespace-nowrap">{formatBusinessDate(from)}</TableCell>
            <TableCell />
            <TableCell className="font-medium">{t("openingBalance")}</TableCell>
            <TableCell /><TableCell />
            <TableCell className="text-right font-medium"><Balance value={statement.opening} sideLabels={sides} /></TableCell>
          </TableRow>
          {statement.lines.length === 0 ? (
            <TableRow><TableCell colSpan={6} className="py-6 text-center text-muted-foreground">{t("noMovements")}</TableCell></TableRow>
          ) : statement.lines.map((l, i) => (
            <TableRow key={`${l.entryId}-${i}`}>
              <TableCell className="whitespace-nowrap">{formatBusinessDate(l.entryDate)}</TableCell>
              <TableCell className="whitespace-nowrap">{l.voucherNumber}</TableCell>
              <TableCell className="max-w-64 truncate">{l.narration}</TableCell>
              <TableCell className="text-right">{l.debit !== "0.00" ? <Amount value={l.debit} /> : null}</TableCell>
              <TableCell className="text-right">{l.credit !== "0.00" ? <Amount value={l.credit} /> : null}</TableCell>
              <TableCell className="text-right"><Balance value={l.running} sideLabels={sides} /></TableCell>
            </TableRow>
          ))}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell className="whitespace-nowrap">{formatBusinessDate(to)}</TableCell>
            <TableCell />
            <TableCell>{t("closingBalance")}</TableCell>
            <TableCell className="text-right"><Amount value={statement.totalDebit} /></TableCell>
            <TableCell className="text-right"><Amount value={statement.totalCredit} /></TableCell>
            <TableCell className="text-right"><Balance value={statement.closing} sideLabels={sides} /></TableCell>
          </TableRow>
        </TableFooter>
      </Table>
    </div>
  );
}


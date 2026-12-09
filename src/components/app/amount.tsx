import { formatINR, signedParts } from "@/lib/money";
import { cn } from "@/lib/utils";

/** An amount in Indian format (₹12,34,567.00). Tabular figures keep columns aligned. */
export function Amount({ value, className }: { value: string; className?: string }) {
  return <span className={cn("tabular-nums whitespace-nowrap", className)}>{formatINR(value)}</span>;
}

/** A signed running balance: plain for cash/bank (minus when overdrawn); with a side label in the advanced view. */
export function Balance({ value, sideLabels, className }: { value: string; sideLabels?: { DR: string; CR: string }; className?: string }) {
  if (!sideLabels) return <Amount value={value} className={className} />;
  const p = signedParts(value);
  return (
    <span className={cn("tabular-nums whitespace-nowrap", className)}>
      {formatINR(p.amount)}{p.side === "NIL" ? "" : ` ${sideLabels[p.side]}`}
    </span>
  );
}

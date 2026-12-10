import { StatusBadge } from "@/components/app/status-badge";

const TONE: Record<string, "success" | "warning" | "neutral" | "danger"> = { UPCOMING: "neutral", ACTIVE: "success", ON_HOLD: "warning", COMPLETED: "neutral", CLOSED: "neutral" };

export function SiteStatusBadge({ status, label }: { status: string; label: string }) {
  return <StatusBadge tone={TONE[status] ?? "neutral"}>{label}</StatusBadge>;
}

/** Work progress (a percentage of work done, not money). */
export function ProgressBar({ value, label }: { value: string; label: string }) {
  return (
    <div className="grid gap-1">
      <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Number(value)} aria-label={label}>
        <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, Math.max(0, Number(value)))}%` }} />
      </div>
      <span className="text-xs text-muted-foreground">{label}</span>
    </div>
  );
}

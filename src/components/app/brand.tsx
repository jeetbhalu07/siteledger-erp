import { cn } from "@/lib/utils";

/** Product mark: a simple ledger-line monogram, no imagery. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground", className)}
    >
      <svg viewBox="0 0 24 24" className="size-[60%]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
        <path d="M5 19V9l7-4 7 4v10" />
        <path d="M9 19v-5h6v5" />
      </svg>
    </span>
  );
}

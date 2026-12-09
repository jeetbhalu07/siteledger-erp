import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Plain GET filter form (works without JavaScript; filters live in the URL so they can be shared and bookmarked).
 * Children are labelled inputs; one "Show" button applies them.
 */
export async function FilterBar({ children, label }: { children: ReactNode; label: string }) {
  const t = await getTranslations("common");
  return (
    <form method="get" role="search" aria-label={label} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-end">
      {children}
      <Button type="submit" variant="secondary" className="sm:col-span-2 lg:col-span-1">
        <Search className="size-4" aria-hidden />
        {t("apply")}
      </Button>
    </form>
  );
}

export function FilterField({ id, label, children, wide }: { id: string; label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "grid gap-1.5 sm:col-span-2 lg:min-w-56 lg:flex-1" : "grid gap-1.5 lg:w-44"}>
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      {children}
    </div>
  );
}

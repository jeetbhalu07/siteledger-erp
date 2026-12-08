import { ChevronLeft, ChevronRight } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";

/** Server-rendered pagination using plain links (works without JavaScript). */
export async function Pager({
  page,
  pages,
  total,
  hrefFor,
}: {
  page: number;
  pages: number;
  total: number;
  hrefFor: (page: number) => string;
}) {
  const t = await getTranslations("common");
  return (
    <nav className="flex items-center justify-between gap-2 pt-2 text-sm" aria-label={t("pageOf", { page, pages })}>
      <span className="text-muted-foreground">{t("showingCount", { count: total })}</span>
      <div className="flex items-center gap-2">
        <span className="hidden text-muted-foreground sm:inline">{t("pageOf", { page, pages })}</span>
        {page > 1 ? (
          <Button asChild variant="outline" size="icon">
            <Link href={hrefFor(page - 1)} aria-label={t("previous")}>
              <ChevronLeft />
            </Link>
          </Button>
        ) : (
          <Button variant="outline" size="icon" disabled aria-label={t("previous")}>
            <ChevronLeft />
          </Button>
        )}
        {page < pages ? (
          <Button asChild variant="outline" size="icon">
            <Link href={hrefFor(page + 1)} aria-label={t("next")}>
              <ChevronRight />
            </Link>
          </Button>
        ) : (
          <Button variant="outline" size="icon" disabled aria-label={t("next")}>
            <ChevronRight />
          </Button>
        )}
      </div>
    </nav>
  );
}

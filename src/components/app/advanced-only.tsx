import { getTranslations } from "next-intl/server";
import { SlidersHorizontal } from "lucide-react";
import { EmptyState } from "./empty-state";
import { PageHeader } from "./page-header";

/** Shown instead of an advanced-view screen when the user is in the simple view. */
export async function AdvancedOnly({ title }: { title: string }) {
  const t = await getTranslations("common");
  return (
    <div className="grid gap-5">
      <PageHeader title={title} />
      <EmptyState icon={SlidersHorizontal} title={t("advancedOnly")} />
    </div>
  );
}

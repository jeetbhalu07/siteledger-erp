import { SEGMENT_LABELS } from "@/config/navigation";
import { REPORTS } from "@/features/accounting/reports";

type Translate = (key: never) => string;

/**
 * Breadcrumb label for one path segment. Report pages use the report's name (advanced report names come from the
 * advanced-only `acct.*` namespace; those pages exist only in the advanced view). Ids and other segments without a
 * page name get a neutral "Details".
 */
export function segmentLabel(t: Translate, seg: string, parent: string | undefined, grandparent?: string): string {
  const tr = (k: string) => t(k as never);
  if (parent === "reports") {
    const r = REPORTS.find((x) => x.key === seg);
    if (r) return tr(r.advanced ? `acct.report_${r.msg}` : `reports.report_${r.msg}`);
  }
  const key = SEGMENT_LABELS[seg];
  if (key) return tr(`nav.${key}`);
  if (parent === "entries" && seg === "new") return tr("entries.new");
  if (parent === "entries" && seg === "quick") return tr("quick.title");
  if (parent === "entries" && seg === "offline") return tr("offline.title");
  if (grandparent === "sites" && seg === "budget") return tr("budgets.title");
  if (grandparent === "entries" && seg === "edit") return tr("entries.editTitle");
  if (parent === "imports" && seg === "manual") return tr("imports.manualTitle");
  if (parent === "sites" && seg === "new") return tr("sites.new");
  if (grandparent === "sites" && seg === "edit") return tr("sites.edit");
  if (parent === "parties" && seg === "new") return tr("parties.new");
  if (parent === "rojmel" && seg === "closes") return tr("rojmel.countsTitle");
  if (parent === "rojmel" && seg === "custody") return tr("custody.title");
  if (parent === "users") return tr("users.details");
  return tr("nav.details");
}

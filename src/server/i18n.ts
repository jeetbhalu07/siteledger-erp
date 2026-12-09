import "server-only";
import { getTranslations } from "next-intl/server";

/** Server-side variant of the activity label lookup. */
export async function getActivityLabel() {
  const t = await getTranslations("activity");
  return (action: string) => {
    const key = action.replaceAll(".", "_");
    return t.has(key as never) ? t(key as never) : action;
  };
}

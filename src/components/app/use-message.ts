"use client";

import { useTranslations } from "next-intl";
import { useCallback } from "react";

/** Resolves server-provided message keys ("FORBIDDEN" → errors.FORBIDDEN, "password.tooShort" as is). */
export function useMessage() {
  const t = useTranslations();
  return useCallback(
    (key: string | undefined, values?: Record<string, string | number>) => {
      if (!key) return t("errors.INTERNAL");
      const full = key.includes(".") ? key : `errors.${key}`;
      // Keys come from the server's closed set; fall back safely if one is missing.
      return t.has(full as never) ? t(full as never, values as never) : t("errors.INTERNAL");
    },
    [t],
  );
}

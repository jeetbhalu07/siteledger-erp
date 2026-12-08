"use client";

import { useTranslations } from "next-intl";

/** Human label for an audit action key; falls back to the raw key for unknown actions. */
export function useActivityLabel() {
  const t = useTranslations("activity");
  return (action: string) => {
    const key = action.replaceAll(".", "_");
    return t.has(key as never) ? t(key as never) : action;
  };
}

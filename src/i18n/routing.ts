import { defineRouting } from "next-intl/routing";

export const routing = defineRouting({
  locales: ["en", "gu"],
  defaultLocale: "en",
  localePrefix: "always",
});

export type Locale = (typeof routing.locales)[number];

export function isLocale(value: string): value is Locale {
  return (routing.locales as readonly string[]).includes(value);
}

"use client";

import { useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { Languages, Monitor, Moon, Sun } from "lucide-react";
import { usePathname, useRouter } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { setLocaleAction } from "@/features/account/actions";

const LOCALE_LABEL: Record<Locale, "english" | "gujarati"> = { en: "english", gu: "gujarati" };

export function useSwitchLocale(persist: boolean) {
  const router = useRouter();
  const pathname = usePathname();
  const [, start] = useTransition();
  return (next: Locale) =>
    start(async () => {
      if (persist) await setLocaleAction({ locale: next });
      router.replace(pathname, { locale: next });
    });
}

export function LanguageMenu({ persist = false }: { persist?: boolean }) {
  const t = useTranslations("preferences");
  const locale = useLocale();
  const switchLocale = useSwitchLocale(persist);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={t("language")}>
          <Languages />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={locale} onValueChange={(v) => switchLocale(v as Locale)}>
          {routing.locales.map((l) => (
            <DropdownMenuRadioItem key={l} value={l} lang={l}>
              {t(LOCALE_LABEL[l])}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ThemeMenu() {
  const t = useTranslations("preferences");
  const { theme, setTheme } = useTheme();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={t("theme")}>
          <Sun className="dark:hidden" />
          <Moon className="hidden dark:block" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={theme ?? "system"} onValueChange={setTheme}>
          <DropdownMenuRadioItem value="light"><Sun />{t("light")}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark"><Moon />{t("dark")}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system"><Monitor />{t("systemTheme")}</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

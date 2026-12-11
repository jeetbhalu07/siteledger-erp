"use client";

import { useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { Languages, Lock, LogOut, Monitor, Moon, SlidersHorizontal, Sun } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Link, useRouter } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";
import { setUiModeAction } from "@/features/account/actions";
import { useSignOut } from "@/components/offline/sign-out";
import { useSwitchLocale } from "@/components/app/preference-controls";
import type { ShellData } from "./types";

function initials(name: string) {
  return name.split(/\s+/u).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("");
}

export function UserMenu({ data }: { data: ShellData }) {
  const t = useTranslations("preferences");
  const tn = useTranslations("nav");
  const locale = useLocale();
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const switchLocale = useSwitchLocale(true);
  const [pending, start] = useTransition();
  const signOut = useSignOut();

  return (
    <>
    {signOut.dialog}
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="rounded-full" aria-label={tn("account")}>
          <Avatar className="size-8">
            <AvatarFallback className="text-xs">{initials(data.user.name)}</AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="grid font-normal">
          <span className="truncate font-medium">{data.user.name}</span>
          <span className="truncate text-xs text-muted-foreground">{data.user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {data.canAdvanced ? (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <SlidersHorizontal />
              {t("mode")}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-64">
              <DropdownMenuRadioGroup
                value={data.mode}
                onValueChange={(v) =>
                  start(async () => {
                    await setUiModeAction({ mode: v as "simple" | "advanced" });
                    router.refresh();
                  })
                }
              >
                <DropdownMenuRadioItem value="simple" disabled={pending}>
                  <span className="grid">
                    <span>{t("simple")}</span>
                    <span className="text-xs text-muted-foreground">{t("simpleHint")}</span>
                  </span>
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="advanced" disabled={pending}>
                  <span className="grid">
                    <span>{t("advanced")}</span>
                    <span className="text-xs text-muted-foreground">{t("advancedHint")}</span>
                  </span>
                </DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        ) : null}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Sun className="dark:hidden" />
            <Moon className="hidden dark:block" />
            {t("theme")}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup value={theme ?? "system"} onValueChange={setTheme}>
              <DropdownMenuRadioItem value="light"><Sun />{t("light")}</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="dark"><Moon />{t("dark")}</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="system"><Monitor />{t("systemTheme")}</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Languages />
            {t("language")}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup value={locale} onValueChange={(v) => switchLocale(v as Locale)}>
              {routing.locales.map((l) => (
                <DropdownMenuRadioItem key={l} value={l} lang={l}>
                  {t(l === "en" ? "english" : "gujarati")}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuItem asChild>
          <Link href="/account/security">
            <Lock />
            {tn("security")}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => signOut.request()} disabled={pending || signOut.pending}>
          <LogOut />
          {t("signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    </>
  );
}

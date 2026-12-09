"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { User } from "lucide-react";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { useRouter } from "@/i18n/navigation";
import { searchPeopleAction } from "@/features/users/actions";
import { NAV_ICONS } from "./nav-icon";
import type { ShellData } from "./types";

type Person = { membershipId: string; name: string; email: string };

export function CommandPalette({
  data,
  open,
  onOpenChange,
}: {
  data: ShellData;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const t = useTranslations("nav");
  const tc = useTranslations("common");
  const router = useRouter();
  const [q, setQ] = useState("");
  const [people, setPeople] = useState<Person[]>([]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        onOpenChange(!open);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!data.canSearchPeople || q.trim().length < 2) return;
    let cancelled = false;
    const id = setTimeout(async () => {
      const r = await searchPeopleAction({ q });
      if (!cancelled && r.ok) setPeople(r.data);
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [q, data.canSearchPeople]);

  function go(href: string) {
    onOpenChange(false);
    setQ("");
    router.push(href);
  }

  const pages = [...data.main, ...data.settings, ...data.account];
  const shownPeople =
    data.canSearchPeople && q.trim().length >= 2 ? people : [];
  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title={tc("search")}
      description={t("searchPlaceholder")}
    >
      <Command>
        <CommandInput
          placeholder={t("searchPlaceholder")}
          value={q}
          onValueChange={setQ}
        />
        <CommandList>
          <CommandEmpty>{tc("showingCount", { count: 0 })}</CommandEmpty>
          <CommandGroup heading={t("pages")}>
            {pages.map((p) => {
              const Icon = NAV_ICONS[p.icon];
              return (
                <CommandItem
                  key={p.href}
                  value={`page ${t(p.label)}`}
                  onSelect={() => go(p.href)}
                >
                  <Icon />
                  {t(p.label)}
                </CommandItem>
              );
            })}
          </CommandGroup>
          {shownPeople.length ? (
            <CommandGroup heading={t("people")}>
              {shownPeople.map((p) => (
                <CommandItem
                  key={p.membershipId}
                  value={`person ${p.name} ${p.email}`}
                  onSelect={() => go(`/settings/users/${p.membershipId}`)}
                >
                  <User />
                  <span className="truncate">{p.name}</span>
                  <span className="ml-auto truncate text-xs text-muted-foreground">
                    {p.email}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}

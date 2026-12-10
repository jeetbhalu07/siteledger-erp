"use client";

import { useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Check, ChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { useMessage } from "./use-message";

/** Label + control + translated error, with an "(Optional)" marker. */
export function TextField({ id, label, error, optional, hint, children }: { id: string; label: string; error?: string; optional?: boolean; hint?: string; children: ReactNode }) {
  const t = useTranslations("common");
  const msg = useMessage();
  return (
    <Field data-invalid={!!error}>
      <FieldLabel htmlFor={id}>
        {label}
        {optional ? <span className="font-normal text-muted-foreground"> ({t("optional")})</span> : null}
      </FieldLabel>
      {children}
      {hint ? <FieldDescription>{hint}</FieldDescription> : null}
      {error ? <FieldError>{msg(error)}</FieldError> : null}
    </Field>
  );
}

/** Shows server-side field errors on a react-hook-form form (the server always re-validates). */
export function applyFieldErrors(r: { ok: boolean; error?: { fieldErrors?: Record<string, string[]> } }, setError: (name: never, e: { message?: string }) => void) {
  if (!r.ok && r.error?.fieldErrors) for (const [k, v] of Object.entries(r.error.fieldErrors)) setError(k as never, { message: v[0] });
}

export type PickerAccount = { id: string; code: string; name: string; nameGu: string | null; accountClass?: string };

/** Account name in the current language ("Gujarati name" falls back to the English name). */
export function useAccountName() {
  const locale = useLocale();
  return (a: { name: string; nameGu?: string | null }) => (locale === "gu" && a.nameGu ? a.nameGu : a.name);
}

/**
 * Searchable account chooser (combobox). Grouped by kind of account; finds by code or name in either language.
 * Keyboard: Enter/Space opens, type to filter, arrows + Enter choose.
 */
export function AccountPicker({
  id, value, onChange, accounts, invalid, placeholder, groupLabel, showCode,
}: {
  id: string; value: string; onChange: (id: string) => void; accounts: PickerAccount[]; invalid?: boolean; placeholder: string;
  groupLabel?: (accountClass: string) => string; showCode?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const t = useTranslations("entries");
  const name = useAccountName();
  const selected = accounts.find((a) => a.id === value);
  const groups = new Map<string, PickerAccount[]>();
  for (const a of accounts) {
    const k = groupLabel && a.accountClass ? a.accountClass : "";
    groups.set(k, [...(groups.get(k) ?? []), a]);
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button id={id} type="button" variant="outline" role="combobox" aria-expanded={open} aria-invalid={invalid}
          className={cn("h-10 w-full justify-between font-normal", !selected && "text-muted-foreground")}>
          <span className="truncate">{selected ? `${showCode ? `${selected.code} · ` : ""}${name(selected)}` : placeholder}</span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-64 p-0" align="start">
        <Command filter={(v, search) => (v.toLowerCase().includes(search.toLowerCase()) ? 1 : 0)}>
          <CommandInput placeholder={t("searchAccounts")} />
          <CommandList>
            <CommandEmpty>{t("noAccountsFound")}</CommandEmpty>
            {[...groups.entries()].map(([cls, list]) => (
              <CommandGroup key={cls || "all"} heading={cls && groupLabel ? groupLabel(cls) : undefined}>
                {list.map((a) => (
                  <CommandItem key={a.id} value={`${a.code} ${a.name} ${a.nameGu ?? ""} ${a.id}`} onSelect={() => { onChange(a.id); setOpen(false); }}>
                    <Check className={cn("size-4", a.id === value ? "opacity-100" : "opacity-0")} aria-hidden />
                    <span className="truncate">{showCode ? <span className="text-muted-foreground">{a.code} · </span> : null}{name(a)}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** Native select styled like the inputs: works in plain GET filter forms without JavaScript. */
export function NativeSelect({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <select
      className={cn("h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30", className)}
      {...props}
    />
  );
}

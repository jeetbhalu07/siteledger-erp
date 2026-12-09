"use client";

import { useTranslations } from "next-intl";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, UserPlus } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useRouter } from "@/i18n/navigation";
import type { QuickAction } from "./types";

const ICONS = { addUser: UserPlus, moneyIn: ArrowDownLeft, moneyOut: ArrowUpRight, transfer: ArrowLeftRight } as const;

export function useQuickActionLabels() {
  const tu = useTranslations("users");
  const te = useTranslations("entries");
  return (a: QuickAction) => ({ addUser: tu("add"), moneyIn: te("intent_MONEY_IN"), moneyOut: te("intent_MONEY_OUT"), transfer: te("intent_TRANSFER") })[a.key];
}

/** Bottom sheet with the role's quick actions (mobile "Add" button). */
export function QuickActionsSheet({ actions, open, onOpenChange }: { actions: QuickAction[]; open: boolean; onOpenChange: (o: boolean) => void }) {
  const t = useTranslations("nav");
  const label = useQuickActionLabels();
  const router = useRouter();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="rounded-t-2xl pb-[max(1rem,env(safe-area-inset-bottom))]">
        <SheetHeader>
          <SheetTitle>{t("quickActions")}</SheetTitle>
          {actions.length === 0 ? <SheetDescription>{t("noQuickActions")}</SheetDescription> : <SheetDescription className="sr-only">{t("quickActions")}</SheetDescription>}
        </SheetHeader>
        <div className="grid grid-cols-3 gap-3 px-4 pb-2">
          {actions.map((a) => {
            const Icon = ICONS[a.key];
            return (
              <button
                key={a.key}
                type="button"
                onClick={() => {
                  onOpenChange(false);
                  router.push(a.href);
                }}
                className="flex flex-col items-center gap-2 rounded-xl border p-4 text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <span className="flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <Icon className="size-5" aria-hidden />
                </span>
                {label(a)}
              </button>
            );
          })}
        </div>
      </SheetContent>
    </Sheet>
  );
}

export { ICONS as QUICK_ACTION_ICONS };

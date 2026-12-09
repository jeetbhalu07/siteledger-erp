"use client";

import { useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { signOutAction } from "@/features/auth/actions";

export function SignOutButton() {
  const t = useTranslations("preferences");
  const locale = useLocale();
  const [pending, start] = useTransition();
  return (
    <Button variant="ghost" size="icon" aria-label={t("signOut")} disabled={pending} onClick={() => start(() => signOutAction(locale))}>
      <LogOut />
    </Button>
  );
}

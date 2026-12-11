"use client";

import { useTranslations } from "next-intl";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSignOut } from "@/components/offline/sign-out";

/** Sign-out outside the app shell (setup). Unsent entries on this device are never removed without asking. */
export function SignOutButton() {
  const t = useTranslations("preferences");
  const signOut = useSignOut();
  return (
    <>
      {signOut.dialog}
      <Button variant="ghost" size="icon" aria-label={t("signOut")} disabled={signOut.pending} onClick={() => signOut.request()}>
        <LogOut />
      </Button>
    </>
  );
}

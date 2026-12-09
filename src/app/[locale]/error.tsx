"use client";

import { AlertTriangle } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations();
  return (
    <main className="flex min-h-[60dvh] flex-col items-center justify-center gap-4 p-6 text-center" role="alert">
      <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10">
        <AlertTriangle className="size-6 text-destructive" aria-hidden />
      </div>
      <h1 className="text-xl font-semibold">{t("errors.pageErrorTitle")}</h1>
      <p className="max-w-sm text-sm text-muted-foreground">{t("errors.pageErrorBody")}</p>
      <div className="flex gap-2">
        <Button onClick={() => reset()}>{t("common.retry")}</Button>
        <Button asChild variant="outline">
          <Link href="/">{t("nav.home")}</Link>
        </Button>
      </div>
    </main>
  );
}

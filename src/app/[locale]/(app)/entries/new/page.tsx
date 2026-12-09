import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, BookOpen, HandCoins, Lock, Undo2, UserMinus, UserPlus } from "lucide-react";
import type { Locale } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { can } from "@/server/authz/authorize";
import { entryFormData } from "@/features/accounting/queries";
import { PageHeader } from "@/components/app/page-header";
import { ActivationNotice } from "@/components/app/activation-notice";
import { EmptyState } from "@/components/app/empty-state";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { Button } from "@/components/ui/button";
import { EntryForm } from "../entry-form";

export async function generateMetadata({ params }: PageProps<"/[locale]/entries/new">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "entries" });
  return { title: t("new") };
}

const ICONS = {
  MONEY_IN: ArrowDownLeft, MONEY_OUT: ArrowUpRight, TRANSFER: ArrowLeftRight, OWNER_CAPITAL_IN: UserPlus, OWNER_DRAWINGS: UserMinus,
  OWNER_PAID_EXPENSE: HandCoins, OWNER_REIMBURSE: Undo2, MANUAL_JOURNAL: BookOpen,
} as const;
type Kind = keyof typeof ICONS;
const DAILY: Kind[] = ["MONEY_IN", "MONEY_OUT", "TRANSFER"];
const OWNER: Kind[] = ["OWNER_CAPITAL_IN", "OWNER_DRAWINGS", "OWNER_PAID_EXPENSE", "OWNER_REIMBURSE"];

async function Content({ locale, searchParams }: { locale: Locale; searchParams: PageProps<"/[locale]/entries/new">["searchParams"] }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "voucher.create");
  const [sp, data, t] = await Promise.all([searchParams, entryFormData(ctx), getTranslations("entries")]);
  const advanced = ctx.uiMode === "advanced";
  const requested = typeof sp.intent === "string" ? sp.intent : "";
  const usable = (k: Kind) => data.intents[k]?.enabled && (advanced || !data.intents[k]?.advanced);
  const intent = (Object.keys(ICONS) as Kind[]).includes(requested as Kind) && usable(requested as Kind) ? (requested as Kind) : null;

  if (!data.money.length) {
    return (
      <div className="grid grid-cols-1 gap-5">
        <PageHeader title={t("new")} />
        {!data.activated ? <ActivationNotice canSetup={can(ctx.auth, "business.setup")} /> : null}
        <EmptyState icon={ArrowLeftRight} title={t("needsMoneyAccount")}>
          {can(ctx.auth, "cashbank.manage") ? <Button asChild variant="outline"><Link href="/money">{t("openMoney")}</Link></Button> : null}
        </EmptyState>
      </div>
    );
  }

  if (!intent) {
    const tile = (k: Kind) => {
      const Icon = ICONS[k];
      const enabled = usable(k);
      const body = (
        <>
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
            {enabled ? <Icon className="size-5" aria-hidden /> : <Lock className="size-5" aria-hidden />}
          </span>
          <span className="grid gap-0.5">
            <span className="font-medium">{t(`intent_${k}`)}</span>
            <span className="text-xs text-muted-foreground">{enabled ? t(`hint_${k}`) : t(`blocked_${data.intents[k]?.reason ?? "voucher_gate_closed"}` as never)}</span>
          </span>
        </>
      );
      return enabled ? (
        <Link key={k} href={`/entries/new?intent=${k}`} className="flex items-center gap-3 rounded-xl border p-4 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50">{body}</Link>
      ) : (
        <div key={k} className="flex items-center gap-3 rounded-xl border border-dashed p-4 opacity-70" aria-disabled="true">{body}</div>
      );
    };
    return (
      <div className="grid gap-6">
        <PageHeader title={t("new")} description={t("chooseKind")} />
        {!data.activated ? <ActivationNotice canSetup={can(ctx.auth, "business.setup")}>{t("notActiveDrafts")}</ActivationNotice> : null}
        <section className="grid gap-3" aria-labelledby="daily">
          <h2 id="daily" className="text-sm font-medium text-muted-foreground">{t("dailyEntries")}</h2>
          <div className="grid gap-3 sm:grid-cols-3">{DAILY.map(tile)}</div>
        </section>
        <section className="grid gap-3" aria-labelledby="owners">
          <h2 id="owners" className="text-sm font-medium text-muted-foreground">{t("ownerEntries")}</h2>
          <div className="grid gap-3 sm:grid-cols-2">{OWNER.map(tile)}</div>
        </section>
        {advanced ? (
          <section className="grid gap-3" aria-labelledby="general">
            <h2 id="general" className="text-sm font-medium text-muted-foreground">{t("otherEntries")}</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {tile("MANUAL_JOURNAL")}
              {can(ctx.auth, "import.run") ? (
                <Link href="/imports" className="flex items-center gap-3 rounded-xl border p-4 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><BookOpen className="size-5" aria-hidden /></span>
                  <span className="grid gap-0.5"><span className="font-medium">{t("intent_OPENING_BALANCE")}</span><span className="text-xs text-muted-foreground">{t("hint_OPENING_BALANCE")}</span></span>
                </Link>
              ) : null}
            </div>
          </section>
        ) : null}
      </div>
    );
  }

  return (
    <div className="mx-auto grid w-full max-w-2xl gap-5">
      <PageHeader title={t(`intent_${intent}`)} description={t(`hint_${intent}`)} actions={<Button asChild variant="ghost"><Link href="/entries/new">{t("otherKind")}</Link></Button>} />
      <EntryForm data={data} intent={intent} advanced={advanced} />
    </div>
  );
}

export default async function NewEntryPage({ params, searchParams }: PageProps<"/[locale]/entries/new">) {
  const { locale } = (await params) as { locale: Locale };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} searchParams={searchParams} />
    </Suspense>
  );
}

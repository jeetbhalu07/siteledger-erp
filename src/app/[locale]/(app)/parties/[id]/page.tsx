import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { requirePageContext, requirePagePermission } from "@/server/auth/guards";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/authz/errors";
import { getParty } from "@/features/parties/queries";
import { PageHeader } from "@/components/app/page-header";
import { StatusBadge } from "@/components/app/status-badge";
import { PageSkeleton } from "@/components/shell/shell-skeleton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PartyForm } from "../party-form";
import { PartyActive } from "./party-active";

export async function generateMetadata({ params }: PageProps<"/[locale]/parties/[id]">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "parties" });
  return { title: t("title") };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

async function Content({ locale, id }: { locale: Locale; id: string }) {
  const ctx = await requirePageContext(locale);
  requirePagePermission(ctx, "party.read");
  if (!UUID.test(id)) notFound();
  const p = await getParty(ctx, id).catch((e) => { if (e instanceof AppError && e.code === "NOT_FOUND") notFound(); throw e; });
  const [t, ts] = await Promise.all([getTranslations("parties"), getTranslations("sites")]);
  const manage = can(ctx.auth, "party.manage");
  const title = locale === "gu" && p.form.nameGu ? p.form.nameGu : p.form.name;
  const row = (label: string, value: string | null | undefined) => (
    <div className="grid gap-0.5"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="break-words">{value || "—"}</dd></div>
  );
  return (
    <div className="mx-auto grid w-full max-w-3xl grid-cols-1 gap-5">
      <PageHeader title={title} description={`${p.code}${p.isActive ? "" : ` · ${t("inactive")}`}`} actions={manage ? <PartyActive id={p.id} active={p.isActive} /> : null} />
      <div className="flex flex-wrap gap-1.5">
        {p.kinds.map((k) => <StatusBadge key={k} tone="neutral">{t(`kind_${k}` as never)}</StatusBadge>)}
      </div>
      {p.sites.length || p.hiddenSites ? (
        <Card>
          <CardHeader><CardTitle className="text-base">{t("clientSites")}</CardTitle></CardHeader>
          <CardContent className="grid gap-2 text-sm">
            {p.sites.map((s) => (
              <Link key={s.id} href={`/sites/${s.id}`} className="flex items-center justify-between gap-2 rounded-md border p-2 hover:bg-muted/50">
                <span className="min-w-0 truncate">{s.code} · {locale === "gu" && s.nameGu ? s.nameGu : s.name}</span>
                <StatusBadge tone="neutral">{ts(`status_${s.status}` as never)}</StatusBadge>
              </Link>
            ))}
            {p.hiddenSites ? <p className="text-muted-foreground">{t("hiddenSites", { count: p.hiddenSites })}</p> : null}
          </CardContent>
        </Card>
      ) : null}
      {manage ? (
        <PartyForm initial={p.form} edit={{ id: p.id, version: p.version }} />
      ) : (
        <Card>
          <CardContent className="pt-6">
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              {row(t("phone"), [p.form.phone, p.form.altPhone].filter(Boolean).join(", "))}
              {row(t("contactPerson"), p.form.contactPerson)}
              {row(t("email"), p.form.email)}
              {row(t("address"), [p.form.addressLine, p.form.city, p.form.state, p.form.pincode].filter(Boolean).join(", "))}
              {row(t("gstin"), p.form.gstin)}
              {row(t("pan"), p.panMasked)}
              {row(t("bankAccountNo"), p.bankMasked)}
              {row(t("notes"), p.form.notes)}
            </dl>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export default async function PartyPage({ params }: PageProps<"/[locale]/parties/[id]">) {
  const { locale, id } = (await params) as { locale: Locale; id: string };
  setRequestLocale(locale);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content locale={locale} id={id} />
    </Suspense>
  );
}

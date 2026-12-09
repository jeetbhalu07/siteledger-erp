"use client";

import { Fragment } from "react";
import { useTranslations } from "next-intl";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Link, usePathname } from "@/i18n/navigation";
import { SEGMENT_LABELS } from "@/config/navigation";

export function Breadcrumbs() {
  const t = useTranslations();
  const pathname = usePathname();
  const segments = pathname.split("/").filter(Boolean);
  const crumbs = [
    { href: "/", label: t("nav.home") },
    ...segments.map((seg, i) => {
      const key = SEGMENT_LABELS[seg];
      return { href: `/${segments.slice(0, i + 1).join("/")}`, label: key ? t(`nav.${key}`) : t("users.details") };
    }),
  ];
  return (
    <Breadcrumb aria-label={t("nav.breadcrumb")} className="min-w-0 flex-1 overflow-hidden">
      <BreadcrumbList className="flex-nowrap">
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          return (
            <Fragment key={c.href}>
              {/* Below lg only the current page is shown (no leading separator). */}
              {i > 0 ? <BreadcrumbSeparator className="hidden lg:block" /> : null}
              <BreadcrumbItem className={!last ? "hidden lg:inline-flex" : "min-w-0"}>
                {last ? (
                  <BreadcrumbPage className="truncate">{c.label}</BreadcrumbPage>
                ) : (
                  <BreadcrumbLink asChild>
                    <Link href={c.href}>{c.label}</Link>
                  </BreadcrumbLink>
                )}
              </BreadcrumbItem>
            </Fragment>
          );
        })}
      </BreadcrumbList>
    </Breadcrumb>
  );
}

"use client";

import Link from "next/link";
import { useI18n } from "@/i18n/i18n";

export function StockRelatedNav({
  pre,
  links,
}: {
  pre: boolean;
  links: { id: string; href: string; label: string }[];
}) {
  const { t } = useI18n();
  const heading = pre ? t("stock.relatedListings") : t("stock.relatedStocks");
  return (
    <nav aria-label={heading}>
      <h2 className="font-display text-base font-medium">{heading}</h2>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {links.map((link) => <li key={link.id}>
          <Link className="text-brand-text underline underline-offset-4" prefetch={false} href={link.href}>{link.label}</Link>
        </li>)}
        <li><Link className="underline underline-offset-4" prefetch={false} href="/app/markets">{t("stock.allMarkets")}</Link></li>
      </ul>
    </nav>
  );
}

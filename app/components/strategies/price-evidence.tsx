"use client";

import { ExternalLinkIcon } from "lucide-react";
import { formatDate } from "@/components/ui";
import { useI18n } from "@/i18n/i18n";
import { coingeckoHref, type PriceEvidenceRow } from "@/lib/price-evidence";
import { formatUsd, type PriceSourceKind } from "@/lib/strategies";

/**
 * Where each asset's prices in a test came from, with the first and last
 * recorded close, and the CoinGecko attribution when any came from it.
 */
export function PriceEvidence({ rows }: { rows: PriceEvidenceRow[] }) {
  const { locale, t } = useI18n();
  const close = (c: PriceEvidenceRow["first"]) =>
    c ? t("strategies.evidence.close", { price: formatUsd(c.close, locale), date: formatDate(c.session, locale, "UTC", "—") }) : "—";
  const usesCoingecko = rows.some((r) => r.source === "coingecko");
  return (
    <div className="space-y-3">
      <ul className="divide-y divide-border">
        {rows.map((r) => (
          <li key={r.asset} className="grid gap-1 py-2.5 text-sm first:pt-0 sm:grid-cols-[5.5rem_1fr] sm:gap-3">
            <div className="font-medium">
              {r.asset}
              {r.indexOnly && <span className="block text-xs font-normal text-muted">{t("strategies.evidence.indexOnly")}</span>}
            </div>
            <div className="min-w-0 space-y-0.5">
              <p>
                {r.source === "coingecko" ? (
                  <a className="inline-flex items-center gap-1 underline underline-offset-2" href={coingeckoHref(r.coingeckoId)} rel="noreferrer" target="_blank">
                    {r.coingeckoId ? t("strategies.evidence.coingeckoCoin", { id: r.coingeckoId }) : t("strategies.test.sourceCoingecko")}
                    <ExternalLinkIcon className="size-3" aria-hidden />
                  </a>
                ) : (
                  t(r.fallback ? "strategies.evidence.tokensFeed" : "strategies.evidence.stockFeed")
                )}
              </p>
              {r.mint && <p className="truncate font-mono text-xs text-muted" title={r.mint}>{t("strategies.evidence.mint", { mint: r.mint })}</p>}
              <p className="text-xs text-muted tabular-nums">
                {t("strategies.evidence.closes", { count: r.sessions, first: close(r.first), last: close(r.last) })}
              </p>
              <p className="text-xs text-muted tabular-nums">{t("strategies.evidence.warmUp", { count: r.sessionsBefore })}</p>
            </div>
          </li>
        ))}
      </ul>
      {usesCoingecko && <CoingeckoAttribution />}
    </div>
  );
}

/** The credit CoinGecko asks for wherever its prices are shown. */
export function CoingeckoAttribution() {
  const { t } = useI18n();
  return (
    <p className="text-xs text-muted">
      <a className="underline underline-offset-2" href="https://www.coingecko.com/en/api" rel="noreferrer" target="_blank">
        {t("strategies.evidence.attribution")}
      </a>
    </p>
  );
}

/** A series' source, linking to its CoinGecko coin when it has one. */
export function SourceName({ source, coingeckoId }: { source: PriceSourceKind; coingeckoId: string | null }) {
  const { t } = useI18n();
  if (source === "stock_feed") return <>{t("strategies.evidence.stockFeed")}</>;
  const label = t(source === "coingecko_token" ? "strategies.evidence.coingeckoToken" : "strategies.evidence.coingeckoEtf");
  return (
    <a className="inline-flex items-center gap-1 underline underline-offset-2" href={coingeckoHref(coingeckoId)} rel="noreferrer" target="_blank">
      {coingeckoId ? `${label} · ${coingeckoId}` : label}
      <ExternalLinkIcon className="size-3" aria-hidden />
    </a>
  );
}

/** The closes a session's decision read, such as "QQQ $650.00 · AMD $120.00"; null when none were recorded. */
export function SessionCloses({ closes }: { closes: Record<string, number> }) {
  const { locale, t } = useI18n();
  const entries = Object.entries(closes).filter(([, v]) => Number.isFinite(v));
  if (!entries.length) return null;
  return (
    <p className="text-xs text-muted tabular-nums">
      {t("strategies.evidence.sessionCloses", { closes: entries.map(([a, v]) => `${a} ${formatUsd(v, locale)}`).join(" · ") })}
    </p>
  );
}

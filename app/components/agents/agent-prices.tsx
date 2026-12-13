"use client";

import { formatDate } from "@/components/ui";
import { useI18n } from "@/i18n/i18n";
import { formatUsd, type DecisionPriceInput, type PriceMode, type RunPriceSource } from "@/lib/strategies";
import type { MessageKey } from "@/i18n/i18n";
import { CoingeckoAttribution, SourceName } from "@/components/strategies/price-evidence";

export const PRICE_MODE_LABEL: Record<PriceMode, MessageKey> = {
  stock: "agents.prices.mode.stock",
  coingecko_token: "agents.prices.mode.coingecko_token",
};

const usesCoingecko = (rows: { source: DecisionPriceInput["source"] }[]) => rows.some((r) => r.source !== "stock_feed");

function AssetName({ asset, role }: { asset: string; role: "asset" | "index" }) {
  const { t } = useI18n();
  return (
    <div className="font-medium">
      {asset}
      {role === "index" && <span className="block text-xs font-normal text-muted">{t("strategies.evidence.indexOnly")}</span>}
    </div>
  );
}

/**
 * The prices a decision read, as recorded with it: each series, its source and
 * the last close it saw. Says so when the decision kept none.
 */
export function DecisionPrices({ inputs }: { inputs: { prices: DecisionPriceInput[] } | null }) {
  const { locale, t } = useI18n();
  if (!inputs) return <p className="text-sm text-muted">{t("agents.prices.notRecorded")}</p>;
  return (
    <div className="space-y-2">
      <ul className="divide-y divide-border">
        {inputs.prices.map((p) => (
          <li key={`${p.role}:${p.asset}`} className="grid gap-1 py-2 text-sm first:pt-0 sm:grid-cols-[5.5rem_1fr] sm:gap-3">
            <AssetName asset={p.asset} role={p.role} />
            <div className="min-w-0 space-y-0.5">
              <p><SourceName source={p.source} coingeckoId={p.coingeckoId} /></p>
              <p className="text-xs text-muted tabular-nums">
                {p.lastSession && p.lastClose !== null
                  ? t("agents.prices.lastClose", { count: p.sessions, price: formatUsd(p.lastClose, locale), date: formatDate(p.lastSession, locale, "UTC", "—") })
                  : t("agents.prices.noSessions")}
              </p>
            </div>
          </li>
        ))}
      </ul>
      {usesCoingecko(inputs.prices) && <CoingeckoAttribution />}
    </div>
  );
}

/** Where each series an agent reads comes from, as pinned when it started. */
export function AgentPriceSources({ sources }: { sources: RunPriceSource[] }) {
  const { locale, t } = useI18n();
  if (!sources.length) return <p className="text-sm text-muted">{t("agents.prices.noSources")}</p>;
  return (
    <div className="space-y-2">
      <ul className="divide-y divide-border">
        {sources.map((s) => (
          <li key={`${s.role}:${s.asset}`} className="grid gap-1 py-2 text-sm first:pt-0 sm:grid-cols-[5.5rem_1fr] sm:gap-3">
            <AssetName asset={s.asset} role={s.role} />
            <div className="min-w-0 space-y-0.5">
              <p><SourceName source={s.source} coingeckoId={s.coingeckoId} /></p>
              {s.mint && <p className="truncate font-mono text-xs text-muted" title={s.mint}>{t("strategies.evidence.mint", { mint: s.mint })}</p>}
              {s.pinnedAt && <p className="text-xs text-muted">{t("agents.prices.pinned", { date: formatDate(s.pinnedAt, locale, "UTC", "—") })}</p>}
            </div>
          </li>
        ))}
      </ul>
      {usesCoingecko(sources) && <CoingeckoAttribution />}
    </div>
  );
}

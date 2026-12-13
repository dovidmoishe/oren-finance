import type { StrategyTestResult, TestAssetSource } from "./strategies";

/** The CoinGecko page of a coin, for the attribution link; the API page when the coin is unknown. */
export function coingeckoHref(coingeckoId: string | null) {
  return coingeckoId ? `https://www.coingecko.com/en/coins/${encodeURIComponent(coingeckoId)}` : "https://www.coingecko.com/en/api";
}

/** One asset's recorded closes in a test: where they came from, how many and the first and last. */
export interface PriceEvidenceRow extends TestAssetSource {
  /** True for the market index the strategy reads but does not trade. */
  indexOnly: boolean;
  /** Sessions in the window with a recorded close for this asset. */
  sessions: number;
  first: { session: string; close: number } | null;
  last: { session: string; close: number } | null;
}

/**
 * Every asset a test priced, from the sources and closes it recorded: the
 * traded assets, then the index when the strategy does not trade it.
 * Nothing is filled in; an asset with no recorded close has no first or last.
 */
export function priceEvidence(r: Pick<StrategyTestResult, "sources" | "indexSource" | "days">): PriceEvidenceRow[] {
  const traded = new Set(r.sources.map((s) => s.asset));
  const all = traded.has(r.indexSource.asset) ? r.sources : [...r.sources, r.indexSource];
  return all.map((s) => {
    const closes = r.days.flatMap((d) => (Number.isFinite(d.closes[s.asset]) ? [{ session: d.session, close: d.closes[s.asset] }] : []));
    return { ...s, indexOnly: !traded.has(s.asset), sessions: closes.length, first: closes[0] ?? null, last: closes.at(-1) ?? null };
  });
}

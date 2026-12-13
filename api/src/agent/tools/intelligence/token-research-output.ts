import type {
  DexSection,
  MarketSection,
  TokenResearch,
} from '../../../market/token-research.service';

/** What the model must keep in mind when it explains token market data. */
export const TOKEN_MARKET_RULES =
  'These figures describe one tokenized version of the stock on Solana (for example NVDAx), not the listed shares. ' +
  "stock_divergence_pct compares the token price with Oren's reference stock price; a gap can come from market hours, a stale quote or thin liquidity, so never call it mispricing or arbitrage. " +
  'Swap counts are transactions across DEX pools, not unique wallets, and say nothing about who traded. ' +
  'Cite the source and as_of or fetched_at time for any number you use. When a section is unavailable, say so; never estimate it. ' +
  'Never turn these figures alone into a buy or sell call.';

const round = (n: number | undefined, places = 2) =>
  n === undefined ? null : Number(n.toFixed(places));

function marketView(market: MarketSection) {
  if (market.status !== 'ok') return { unavailable: market.reason };
  return {
    source: market.source,
    coin_id: market.coinId,
    token: market.symbol ?? null,
    price_usd: market.priceUsd,
    change_24h_pct: round(market.change24hPct),
    volume_24h_usd: round(market.volume24hUsd, 0),
    market_cap_usd: round(market.marketCapUsd, 0),
    as_of: market.updatedAt ?? null,
    stock_price_usd: market.stockPriceUsd ?? null,
    stock_divergence_pct: round(market.gapPct),
    url: market.url,
  };
}

function dexView(dex: DexSection) {
  if (dex.status !== 'ok') return { unavailable: dex.reason };
  return {
    source: dex.source,
    token: dex.symbol ?? dex.mint,
    mint: dex.mint,
    fetched_at: dex.fetchedAt,
    pool_count: dex.poolCount,
    liquidity_usd: round(dex.liquidityUsd, 0),
    volume_24h_usd: round(dex.volume24hUsd, 0),
    swaps_1h: dex.trades1h ?? null,
    swaps_24h: dex.trades24h ?? null,
    buy_share_24h_pct:
      dex.buyShare24h === undefined ? null : round(dex.buyShare24h * 100, 1),
    top_pools: dex.topPools.map((p) => ({
      name: p.name ?? p.address,
      dex: p.dex ?? null,
      liquidity_usd: round(p.liquidityUsd, 0),
      volume_24h_usd: round(p.volume24hUsd, 0),
    })),
  };
}

/** The concise, traceable view of token research the model reads. */
export function tokenResearchModelOutput(research: TokenResearch) {
  return {
    market: marketView(research.market),
    dex: dexView(research.dex),
    rules: TOKEN_MARKET_RULES,
  };
}

const usd = (n: number | undefined) =>
  n === undefined
    ? '—'
    : '$' +
      n.toLocaleString('en-US', {
        notation: n >= 1e6 ? 'compact' : 'standard',
        maximumFractionDigits: 2,
      });
const pct = (n: number | undefined) =>
  n === undefined ? '—' : (n > 0 ? '+' : '') + n.toFixed(2) + '%';

/** One details line per available section, for the analysis details block. */
export function tokenResearchDetails(research: TokenResearch): string[] {
  const lines: string[] = [];
  const { market, dex } = research;
  if (market.status === 'ok')
    lines.push(
      `${market.symbol ?? market.coinId} on CoinGecko · ${usd(market.priceUsd)} · 24h ${pct(market.change24hPct)} · volume ${usd(market.volume24hUsd)} · market cap ${usd(market.marketCapUsd)} · vs stock ${pct(market.gapPct)}. As of ${market.updatedAt ?? 'unknown'}.`,
    );
  if (dex.status === 'ok')
    lines.push(
      `${dex.symbol ?? dex.mint} DEX pools (${dex.poolCount}) · liquidity ${usd(dex.liquidityUsd)} · 24h volume ${usd(dex.volume24hUsd)} · 24h swaps ${dex.trades24h ? `${dex.trades24h.buys} buys / ${dex.trades24h.sells} sells` : '—'}. GeckoTerminal, fetched ${dex.fetchedAt}.`,
    );
  return lines;
}

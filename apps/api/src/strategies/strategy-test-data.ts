import { Injectable, Logger } from '@nestjs/common';
import type { PriceMode, TestAssetSource } from '../../types/strategies';
import {
  COINGECKO_ETF_COINS,
  CoinGeckoClient,
  type SessionClose,
} from '../coingecko/coingecko.client';
import { TokensStrategyMarket } from './market';
import { StrategyPriceSources } from './price-sources';
import { INDEX_REF } from './strategy-market';
import { TEST_HISTORY } from './strategy-test';

/** A test cannot get prices for an asset; the message is safe to show. */
export class TestDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TestDataError';
  }
}

const DAY = 86_400_000;
const HOUR = 3_600_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

export interface TestData {
  series: Record<string, SessionClose[]>;
  index: SessionClose[];
  sources: TestAssetSource[];
  indexSource: TestAssetSource;
  warnings: string[];
}

type CloseRef = { assetId: string; mint?: string; coingeckoId?: string };

/** A test's sources, pinned when it starts, with the refs they read. */
export interface PinnedTestSources {
  refs: Record<string, CloseRef>;
  sources: TestAssetSource[];
}

/** The ref a pinned source reads, or null for a source saved before sources were pinned. */
function refOf(source: TestAssetSource): CloseRef | null {
  if (!source.assetId) return null;
  if (source.source === 'coingecko' && source.coingeckoId)
    return { assetId: source.assetId, coingeckoId: source.coingeckoId };
  if (source.source === 'tokens' && source.mint)
    return { assetId: source.assetId, mint: source.mint };
  return null;
}

/**
 * The refs of sources a test saved when it started, or null when any asset
 * lacks one, so an older test resolves again.
 */
export function pinnedRefs(
  tickers: string[],
  sources: TestAssetSource[],
): PinnedTestSources | null {
  const refs: Record<string, CloseRef> = {};
  for (const t of tickers) {
    const source = sources.find((s) => s.asset === t);
    const ref = source && refOf(source);
    if (!ref) return null;
    refs[t] = ref;
  }
  return { refs, sources };
}

/**
 * Daily closes for a strategy test. Sources are pinned when the test starts
 * and the replay reads exactly those. With no price mode, a stock is priced
 * by its CoinGecko token coin, falling back to the Tokens stock feed (and
 * saying so) when CoinGecko lists none. `coingecko_token` refuses that
 * fallback, as a token-priced agent does; `stock` reads as a stock-priced
 * agent does.
 */
@Injectable()
export class StrategyTestData {
  private readonly log = new Logger(StrategyTestData.name);

  constructor(
    private readonly market: TokensStrategyMarket,
    private readonly prices: StrategyPriceSources,
    private readonly coingecko: CoinGeckoClient,
  ) {}

  /** Where each ticker's closes come from, pinned now. */
  async pin(
    tickers: string[],
    mode: PriceMode | undefined,
    now: Date,
  ): Promise<PinnedTestSources> {
    if (!this.coingecko.configured)
      throw new TestDataError('CoinGecko prices are not set up');
    const pinnedAt = now.toISOString();
    const refs: Record<string, CloseRef> = {};
    const sources: TestAssetSource[] = [];
    const add = (
      ticker: string,
      ref: CloseRef,
      mint: string | null,
      fallback = false,
    ) => {
      refs[ticker] = ref;
      sources.push({
        asset: ticker,
        source: ref.coingeckoId ? 'coingecko' : 'tokens',
        coingeckoId: ref.coingeckoId ?? null,
        mint,
        sessionsBefore: 0,
        assetId: ref.assetId,
        pinnedAt,
        ...(mode ? { priceMode: mode } : {}),
        ...(fallback ? { fallback: true } : {}),
      });
    };
    for (const ticker of tickers) {
      const etf = COINGECKO_ETF_COINS[ticker];
      if (etf && mode !== 'stock') {
        add(ticker, { assetId: ticker.toLowerCase(), coingeckoId: etf }, null);
        continue;
      }
      const ref = (await this.market.resolve([ticker], mode))[ticker];
      if (!ref)
        throw new TestDataError(`No tokenized stock was found for ${ticker}`);
      if (mode === 'stock') {
        add(
          ticker,
          ref.coingeckoId
            ? { assetId: ref.assetId, coingeckoId: ref.coingeckoId }
            : { assetId: ref.assetId, mint: ref.mint },
          ref.coingeckoId ? null : ref.mint,
        );
        continue;
      }
      const coin = await this.prices.tokenCoin(ticker, ref.assetId, ref.mint);
      if (coin)
        add(ticker, { assetId: ref.assetId, coingeckoId: coin.id }, coin.mint);
      else if (mode === 'coingecko_token')
        throw new TestDataError(`CoinGecko lists no token price for ${ticker}`);
      else
        add(ticker, { assetId: ref.assetId, mint: ref.mint }, ref.mint, true);
    }
    return { refs, sources };
  }

  /**
   * Closes for every asset and the index over `sessions`, with the warm-up
   * before them. Fails, naming the first date, when a series starts after
   * the window does.
   */
  async load(
    tickers: string[],
    sessions: number[],
    now: Date,
    pinned?: PinnedTestSources | null,
  ): Promise<TestData> {
    const firstSession = sessions[0];
    const lastSession = sessions[sessions.length - 1];
    const { refs, sources } =
      pinned ?? (await this.pin(tickers, undefined, now));
    // Both pin() and pinnedRefs() give a source for every ticker.
    const sourceOf = (t: string) => sources.find((s) => s.asset === t)!;
    const count = TEST_HISTORY + sessions.length + 5;
    // Read as of the last session's published close, so a past window
    // ends where it should.
    const asOf = new Date(Math.min(+now, lastSession + DAY + HOUR));
    const read = async (label: string, ref: CloseRef) => {
      let closes: SessionClose[];
      try {
        closes = await this.market.sessionCloses(ref, asOf, count);
      } catch (e) {
        this.log.warn({
          msg: 'Strategy test prices unavailable',
          asset: label,
          error: e instanceof Error ? e.name : 'NonError',
        });
        throw new TestDataError(`Prices for ${label} are unavailable`);
      }
      const first = closes[0]?.session;
      if (first === undefined || first > firstSession)
        throw new TestDataError(
          first === undefined
            ? `Prices for ${label} are unavailable for these dates`
            : `Prices for ${label} start on ${iso(first)}. Pick a window from then on.`,
        );
      return closes;
    };
    const series: Record<string, SessionClose[]> = {};
    for (const t of tickers) series[t] = await read(t, refs[t]);
    const index = await read('QQQ', INDEX_REF);
    const before = (s: SessionClose[]) =>
      s.filter((c) => c.session < firstSession).length;
    const warnings = tickers
      .filter((t) => sourceOf(t).fallback)
      .map(
        (t) =>
          `CoinGecko lists no coin for ${t}'s tokens, so its prices come from the Tokens stock feed instead.`,
      );
    return {
      series,
      index,
      sources: tickers.map((t) => ({
        ...sourceOf(t),
        sessionsBefore: before(series[t]),
      })),
      indexSource: {
        asset: 'QQQ',
        source: 'coingecko',
        coingeckoId: INDEX_REF.coingeckoId,
        mint: null,
        sessionsBefore: before(index),
      },
      warnings,
    };
  }
}

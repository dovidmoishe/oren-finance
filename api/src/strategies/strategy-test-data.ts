import { Injectable, Logger } from '@nestjs/common';
import type { TestAssetSource } from '../../types/strategies';
import { USDC_MINT } from '../config/constants';
import {
  COINGECKO_ETF_COINS,
  CoinGeckoClient,
  type SessionClose,
} from '../coingecko/coingecko.client';
import { TokensService } from '../tokens/tokens.service';
import { TokensStrategyMarket } from './market';
import { INDEX_REF } from './runner';
import { TEST_HISTORY } from './strategy-test';

/** A test cannot get prices for an asset; the message is safe to show. */
export class TestDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TestDataError';
  }
}

/** How many of a stock's tokens are tried against CoinGecko's contract lookup. */
const MAX_MINTS = 4;
const DAY = 86_400_000;
const HOUR = 3_600_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
/** CoinGecko ids of xStocks, such as `nvidia-xstock`. */
const XSTOCK = /-xstock$/;

export interface TestData {
  series: Record<string, SessionClose[]>;
  index: SessionClose[];
  sources: TestAssetSource[];
  indexSource: TestAssetSource;
  warnings: string[];
}

/**
 * Daily closes for a strategy test, from CoinGecko. ETFs use the reviewed
 * coin list; a stock is found by looking up its tokens' Solana mints (from
 * the Tokens catalog the paper runner trades) with CoinGecko's contract
 * endpoint, most liquid token first. A stock CoinGecko does not list falls
 * back to the Tokens stock feed, and the result says so.
 */
@Injectable()
export class StrategyTestData {
  private readonly log = new Logger(StrategyTestData.name);

  constructor(
    private readonly market: TokensStrategyMarket,
    private readonly tokens: TokensService,
    private readonly coingecko: CoinGeckoClient,
  ) {}

  /** Where each ticker's closes come from. */
  async resolve(tickers: string[]): Promise<{
    refs: Record<
      string,
      { assetId: string; mint?: string; coingeckoId?: string }
    >;
    sources: Record<string, Omit<TestAssetSource, 'sessionsBefore'>>;
  }> {
    if (!this.coingecko.configured)
      throw new TestDataError('CoinGecko prices are not set up');
    const refs: Record<
      string,
      { assetId: string; mint?: string; coingeckoId?: string }
    > = {};
    const sources: Record<string, Omit<TestAssetSource, 'sessionsBefore'>> = {};
    for (const ticker of tickers) {
      const etf = COINGECKO_ETF_COINS[ticker];
      if (etf) {
        refs[ticker] = { assetId: ticker.toLowerCase(), coingeckoId: etf };
        sources[ticker] = {
          asset: ticker,
          source: 'coingecko',
          coingeckoId: etf,
          mint: null,
        };
        continue;
      }
      const ref = (await this.market.resolve([ticker]))[ticker];
      if (!ref)
        throw new TestDataError(`No tokenized stock was found for ${ticker}`);
      const found = await this.coinForStock(ref.assetId, ref.mint);
      if (found) {
        refs[ticker] = { assetId: ref.assetId, coingeckoId: found.id };
        sources[ticker] = {
          asset: ticker,
          source: 'coingecko',
          coingeckoId: found.id,
          mint: found.mint,
        };
      } else {
        refs[ticker] = { assetId: ref.assetId, mint: ref.mint };
        sources[ticker] = {
          asset: ticker,
          source: 'tokens',
          coingeckoId: null,
          mint: ref.mint,
        };
      }
    }
    return { refs, sources };
  }

  /**
   * The CoinGecko coin for a stock. Its tokens are looked up by mint, the
   * traded one first and then the others by liquidity. An xStock is preferred
   * when CoinGecko lists one: like the ETF list, it tracks one share per
   * token and has the longest daily history. Otherwise the first coin found.
   */
  private async coinForStock(
    assetId: string,
    traded: string,
  ): Promise<{ id: string; mint: string } | null> {
    // Every tokenized variant: the asset view lists only some of them.
    const variants = await this.tokens.getVariants(assetId);
    const others = variants
      .filter(
        (v) =>
          v.tradable && v.mint && v.mint !== USDC_MINT && v.mint !== traded,
      )
      .sort((a, b) => (b.liquidity ?? 0) - (a.liquidity ?? 0))
      .map((v) => v.mint);
    let first: { id: string; mint: string } | null = null;
    for (const mint of [traded, ...others].slice(0, MAX_MINTS)) {
      const id = await this.coingecko.coinIdByContract('solana', mint);
      if (!id) continue;
      if (XSTOCK.test(id)) return { id, mint };
      first ??= { id, mint };
    }
    return first;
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
  ): Promise<TestData> {
    const firstSession = sessions[0];
    const lastSession = sessions[sessions.length - 1];
    const { refs, sources } = await this.resolve(tickers);
    const count = TEST_HISTORY + sessions.length + 5;
    // Read as of the last session's published close, so a past window
    // ends where it should.
    const asOf = new Date(Math.min(+now, lastSession + DAY + HOUR));
    const read = async (
      label: string,
      ref: { assetId: string; mint?: string; coingeckoId?: string },
    ) => {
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
      .filter((t) => sources[t].source === 'tokens')
      .map(
        (t) =>
          `CoinGecko lists no coin for ${t}'s tokens, so its prices come from the Tokens stock feed instead.`,
      );
    return {
      series,
      index,
      sources: tickers.map((t) => ({
        ...sources[t],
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

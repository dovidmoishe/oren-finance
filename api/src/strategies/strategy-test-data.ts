import { Injectable, Logger } from '@nestjs/common';
import type { TestAssetSource } from '../../types/strategies';
import {
  COINGECKO_ETF_COINS,
  CoinGeckoClient,
  type SessionClose,
} from '../coingecko/coingecko.client';
import { coinForStock } from '../coingecko/stock-coins';
import { TokensService } from '../tokens/tokens.service';
import { TokensStrategyMarket } from './market';
import { INDEX_REF } from './runner';
import { TEST_HISTORY, TEST_SESSIONS } from './strategy-test';

/** A test cannot get prices for an asset; the message is safe to show. */
export class TestDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TestDataError';
  }
}

export interface TestData {
  series: Record<string, SessionClose[]>;
  index: SessionClose[];
  sources: TestAssetSource[];
  indexSource: TestAssetSource;
  warnings: string[];
}

/**
 * Daily closes for a two-week test, from CoinGecko. ETFs use the reviewed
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

  /** The CoinGecko coin for a stock, from every tokenized variant (the asset view lists only some). */
  private async coinForStock(assetId: string, traded: string) {
    return coinForStock(
      this.coingecko,
      await this.tokens.getVariants(assetId),
      traded,
    );
  }

  /** Closes for every asset and the index, with the warm-up before `firstSession`. */
  async load(
    tickers: string[],
    firstSession: number,
    now: Date,
  ): Promise<TestData> {
    const { refs, sources } = await this.resolve(tickers);
    const sessions = TEST_HISTORY + TEST_SESSIONS + 5;
    const read = async (
      label: string,
      ref: { assetId: string; mint?: string; coingeckoId?: string },
    ) => {
      try {
        return await this.market.sessionCloses(ref, now, sessions);
      } catch (e) {
        this.log.warn({
          msg: 'Strategy test prices unavailable',
          asset: label,
          error: e instanceof Error ? e.name : 'NonError',
        });
        throw new TestDataError(`Prices for ${label} are unavailable`);
      }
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

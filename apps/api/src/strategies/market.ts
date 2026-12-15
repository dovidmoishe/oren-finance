import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { AssetRef, PriceMode } from '../../types/strategies';
import { PAPER_MODEL } from '../../types/paper';
import { USDC_MINT } from '../config/constants';
import {
  COINGECKO_ETF_COINS,
  CoinGeckoClient,
  sessionCloses,
  type SessionClose,
} from '../coingecko/coingecko.client';
import { JupiterClient } from '../execution/jupiter/jupiter.client';
import { usMarketSession } from '../market/us-market-session';
import { STOCK_FEED_SOURCE, stockSessionBars } from '../paper/market-data';
import { quoteTerms } from '../paper/strategy';
import { TokensService } from '../tokens/tokens.service';
import { QuoteUnavailableError, type StrategyMarket } from './strategy-market';

const DAY = 86_400_000;
const REF_TTL_MS = 10 * 60_000;

/** Completed daily closes from the selected stock or CoinGecko feed, and Jupiter quotes for paper fills. */
@Injectable()
export class TokensStrategyMarket implements StrategyMarket {
  constructor(
    private readonly tokens: TokensService,
    private readonly jupiter: JupiterClient,
    private readonly coingecko: CoinGeckoClient,
  ) {}

  async closes(
    ref: { assetId: string; mint?: string; coingeckoId?: string },
    asOf: Date,
    sessions: number,
  ): Promise<number[]> {
    return (await this.sessionCloses(ref, asOf, sessions)).map((c) => c.close);
  }

  /** Completed daily closes with their NYSE session (00:00 UTC of the trading day), oldest first. */
  async sessionCloses(
    ref: { assetId: string; mint?: string; coingeckoId?: string },
    asOf: Date,
    sessions: number,
  ): Promise<SessionClose[]> {
    // About 1.5 calendar days per session leaves room for weekends and holidays.
    const span = Math.ceil(sessions * 1.5 + 10) * DAY;
    if (ref.coingeckoId) {
      // Over 90 days CoinGecko returns one point a day, at 00:00 UTC.
      const from = new Date(+asOf - Math.max(span, 100 * DAY));
      const prices = await this.coingecko.priceRange(
        ref.coingeckoId,
        from,
        asOf,
      );
      return sessionCloses(prices)
        .filter((c) => c.session + DAY <= +asOf)
        .slice(-sessions);
    }
    const raw = await this.tokens.getCanonicalCandles(
      ref.assetId,
      {
        interval: '1D',
        from: Math.floor((+asOf - span) / 1000),
        to: Math.floor(+asOf / 1000),
      },
      ref.mint,
    );
    const daily = stockSessionBars(raw, 'daily');
    if (!daily) throw new Error('no stock-market candles');
    return daily.bars
      .filter((c) => +c.timestamp + DAY <= +asOf)
      .map((c) => ({
        session: Math.floor(+c.timestamp / DAY) * DAY,
        close: c.close,
      }))
      .slice(-sessions);
  }

  async quote(mint: string, side: 'buy' | 'sell', amountRaw: bigint) {
    const buy = side === 'buy';
    try {
      const raw = await this.jupiter.getQuote({
        inputMint: buy ? USDC_MINT : mint,
        outputMint: buy ? mint : USDC_MINT,
        amount: amountRaw.toString(),
        slippageBps: PAPER_MODEL.slippageBps,
        lane: 'background',
      });
      return quoteTerms(raw, mint, side, amountRaw);
    } catch (e) {
      // Jupiter refused, timed out or returned a route that fails its checks.
      // All of it passes without anyone acting, so the runner waits it out.
      throw new QuoteUnavailableError(
        e instanceof Error ? e.name : 'NonError',
        mint,
      );
    }
  }

  regular(at: Date) {
    return usMarketSession(at).regular;
  }

  /**
   * Where each ticker trades: the Tokens asset, its most liquid tradable token
   * and where its daily closes come from (the Tokens stock-market feed, or
   * CoinGecko for a listed ETF). Fixed when a run starts.
   */
  async resolve(
    tickers: string[],
    mode: PriceMode = 'stock',
  ): Promise<Record<string, AssetRef>> {
    // Every run reads the market index (QQQ) from CoinGecko, so without it no
    // run could ever decide: refuse to start rather than hold forever.
    if (!this.coingecko.configured)
      throw new ServiceUnavailableException(
        'Strategy prices are not available right now',
      );
    const refs: Record<string, AssetRef> = {};
    for (const ticker of tickers.map((t) => t.toUpperCase())) {
      const ref = await this.resolveCached(ticker, mode);
      if (ref) refs[ticker] = ref;
    }
    return refs;
  }

  // Starting runs repeats the same few tickers, so each answer is kept for a
  // while instead of asking the shared Tokens key again.
  private readonly refs = new Map<
    string,
    { at: number; ref: Promise<AssetRef | null> }
  >();

  private resolveCached(
    ticker: string,
    mode: PriceMode,
  ): Promise<AssetRef | null> {
    const key = `${mode}:${ticker}`;
    const hit = this.refs.get(key);
    if (hit && Date.now() - hit.at < REF_TTL_MS) return hit.ref;
    const ref = this.resolveOne(ticker, mode);
    this.refs.set(key, { at: Date.now(), ref });
    ref.catch(() => this.refs.delete(key));
    if (this.refs.size > 500) this.refs.delete(this.refs.keys().next().value!);
    return ref;
  }

  private async resolveOne(
    ticker: string,
    mode: PriceMode,
  ): Promise<AssetRef | null> {
    const found = (await this.tokens.searchStocks(ticker)).find(
      (e) => e.ticker.toUpperCase() === ticker,
    );
    if (!found) return null;
    const equity = await this.tokens.getStock(found.id);
    const coingeckoId =
      equity.canonicalMarketSource === STOCK_FEED_SOURCE
        ? undefined
        : COINGECKO_ETF_COINS[ticker];
    // Token mode still requires a tradable mint. Its coin is checked by StrategyPriceSources.
    if (
      mode === 'stock' &&
      equity.canonicalMarketSource !== STOCK_FEED_SOURCE &&
      !coingeckoId
    )
      return null;
    const variant = equity.variants
      .filter((v) => v.tradable && v.mint && v.mint !== USDC_MINT)
      .sort((a, b) => (b.liquidity ?? 0) - (a.liquidity ?? 0))[0];
    if (!variant) return null;
    return {
      assetId: equity.id,
      mint: variant.mint,
      ...(coingeckoId ? { coingeckoId } : {}),
      ...(variant.decimals !== undefined ? { decimals: variant.decimals } : {}),
      ...(variant.uiMultiplier !== undefined
        ? { uiMultiplier: variant.uiMultiplier }
        : {}),
    };
  }
}

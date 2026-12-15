import {
  COINGECKO_ETF_COINS,
  type SessionClose,
} from '../coingecko/coingecko.client';
import type { PaperQuoteTerms } from '../../types/paper';

export const STRATEGY_MARKET = Symbol('STRATEGY_MARKET');

/** Prices and quotes the runner needs; Tokens and Jupiter in the app, fakes in tests. */
export interface StrategyMarket {
  /** Completed daily closes per NYSE session, oldest first, at most `sessions`. Throws when unavailable. */
  closes(
    ref: { assetId: string; mint?: string; coingeckoId?: string },
    asOf: Date,
    sessions: number,
  ): Promise<number[]>;
  /**
   * The same closes with each one's NYSE session (00:00 UTC of its date).
   * Optional: without it a run cannot check freshness, so `coingecko_token`
   * runs wait as if the prices were missing.
   */
  sessionCloses?(
    ref: { assetId: string; mint?: string; coingeckoId?: string },
    asOf: Date,
    sessions: number,
  ): Promise<SessionClose[]>;
  /**
   * A quote for `amountRaw` of the input (micro-USDC to buy, token units to
   * sell). Throws `QuoteUnavailableError` when no usable quote can be had
   * right now; the runner treats any other error as a fault in the step.
   */
  quote(
    mint: string,
    side: 'buy' | 'sell',
    amountRaw: bigint,
  ): Promise<PaperQuoteTerms>;
  /** Whether US stocks trade now (regular session). */
  regular(at: Date): boolean;
}

/** The market index every strategy sees as `ctx.indexCloses`: QQQ, priced by CoinGecko (Tokens has no stock feed for ETFs). */
export const INDEX_REF = {
  assetId: 'invesco-qqq',
  coingeckoId: COINGECKO_ETF_COINS.QQQ,
};

/**
 * No usable quote right now: a rate limit, a timeout, no route, or a quote
 * that failed its checks. The provider will answer again without anyone
 * doing anything, so a run that meets this waits under a `feed` hold and
 * steps again on its normal cadence. It is never paused for the user.
 */
export class QuoteUnavailableError extends Error {
  override name = 'QuoteUnavailableError';
  /**
   * `source` is the failure's class name only: provider messages can carry
   * URLs and keys. `mint` is the token that could not be quoted.
   */
  constructor(
    readonly source: string,
    readonly mint: string,
  ) {
    super(`no usable quote right now (${source})`);
  }
}

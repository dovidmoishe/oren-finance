import { Injectable } from '@nestjs/common';
import { USDC_MINT } from '../config/constants';
import { MarketService } from '../market/market.service';
import { usMarketSession } from '../market/us-market-session';
import { TokensService } from '../tokens/tokens.service';
import type { Equity } from '../../types/equity';
import type { MarketCandle } from '../../types/market';
import type { UsMarketSessionState } from '../../types/market-session';
import { type PaperBar } from '../../types/paper';
import {
  type PaperBarSource,
  type ScreenRow,
  type SwitchReading,
} from '../../types/paper-market';
import {
  STOCK_FEED_SOURCE,
  isNyseTradingDay,
  stockSessionBars,
} from './market-data';
import { DAY, history } from './strategy';
import {
  MARKET_INDEX_ASSET,
  SWING_POLICY,
  analyze,
  marketContext,
  switchReading,
  signalBars,
  type SwingAnalysis,
} from './swing';
import { MarketBenchmarkRepository } from './market-benchmark.repository';

export type ReviewBars = {
  source: PaperBarSource;
  session?: UsMarketSessionState;
  dropped: number;
  /** Null while a stock-sourced asset is outside the regular session. */
  candles: { daily: MarketCandle[]; hourly: MarketCandle[] } | null;
};

export const latestClose = (candles: MarketCandle[]) =>
  candles.reduce((latest, c) => (+c.timestamp > +latest.timestamp ? c : latest))
    .close;
export const barError = (err: unknown) =>
  err instanceof Error &&
  /^(invalid|insufficient_recent)_(hourly|daily)_bars$/.test(err.message)
    ? err.message
    : 'market_data_unavailable';

function bestMint(equity: Equity) {
  return equity.variants
    .filter((v) => v.tradable && v.mint && v.mint !== USDC_MINT)
    .sort((a, b) => (b.liquidity ?? 0) - (a.liquidity ?? 0))[0]?.mint;
}

/**
 * The hourly market scan the cohort shares, and the candles each review reads:
 * the catalog's most liquid stocks on session candles, plus the QQQ backdrop.
 */
@Injectable()
export class MarketScanner {
  constructor(
    private readonly store: MarketBenchmarkRepository,
    private readonly market: MarketService,
    private readonly tokens: TokensService,
  ) {}

  private async catalogRows(): Promise<ScreenRow[]> {
    const rows = new Map<string, ScreenRow>();
    for (let page = 1; ; page++) {
      const result = await this.market.listStocks(page, 50);
      const before = rows.size;
      for (const stock of result.items) {
        if (Object.hasOwn(Object.prototype, stock.id))
          throw new Error('invalid_stock_id');
        rows.set(stock.id, {
          id: stock.id,
          ticker: stock.ticker,
          price: stock.price ?? null,
          change: stock.priceChange24h ?? null,
          volume: stock.volume24h ?? null,
          liquidity: stock.liquidity ?? null,
        });
      }
      if (!result.pagination.hasMore) {
        if (rows.size !== result.pagination.total || !rows.size)
          throw new Error('incomplete_catalog');
        break;
      }
      if (rows.size === before) throw new Error('catalog_page_stalled');
    }
    return [...rows.values()];
  }

  /**
   * One deterministic market scan per clock hour, shared by the cohort. The
   * most liquid catalog stocks with a stock-market feed are read on session
   * candles; only assets with complete history and an entry signal become
   * setups. Scans are keyed by the absolute hour, so they never collide with
   * the first cohort's four-hour screen blocks.
   */
  async scan(
    hour: number,
    asOf: Date,
  ): Promise<{ universe: ScreenRow[]; market: SwitchReading | null }> {
    const saved = await this.store.findScan(hour);
    if (saved) return saved;
    const rows = await this.catalogRows();
    const scanned = rows
      .filter((r) => (r.liquidity ?? 0) >= SWING_POLICY.minLiquidityUsd)
      .sort(
        (a, b) =>
          (b.liquidity ?? 0) - (a.liquidity ?? 0) || a.id.localeCompare(b.id),
      )
      .slice(0, SWING_POLICY.scanLimit);
    // Every scanned asset with complete history counts toward market breadth.
    const analyses: SwingAnalysis[] = [];
    for (const row of scanned) {
      try {
        const equity = await this.tokens.getStock(row.id);
        if (equity.canonicalMarketSource !== STOCK_FEED_SOURCE) {
          row.skipped = 'no_stock_feed';
          continue;
        }
        const mint = bestMint(equity);
        if (!mint) {
          row.skipped = 'no_tradable_variant';
          continue;
        }
        const bars = await this.reviewBars(row.id, mint, true, asOf);
        if (bars.source !== 'stock') {
          row.skipped = 'no_stock_candles';
          continue;
        }
        if (!bars.candles) {
          row.skipped = 'market_closed';
          continue;
        }
        const daily = history(bars.candles.daily, +asOf);
        const hourly = history(bars.candles.hourly, +asOf, 'hourly');
        const analysis = analyze(
          daily,
          signalBars(SWING_POLICY, { daily, hourly }),
          undefined,
          SWING_POLICY.rules,
        );
        analyses.push(analysis);
        if (!analysis.entryRules.length) {
          row.skipped = 'no_signal';
          continue;
        }
        row.setup = {
          mint,
          source: 'stock',
          price: latestClose(bars.candles.hourly),
          analysis,
          rows: daily,
          hourlyRows: hourly,
        };
      } catch (err) {
        row.skipped = barError(err);
      }
    }
    const setups = rows.filter((r) => r.setup);
    const index = await this.indexDaily(asOf);
    const market = marketContext(index.bars, analyses, setups.length);
    const reading = SWING_POLICY.regime
      ? switchReading(index.closes, market.breadthPct, SWING_POLICY.regime)
      : null;
    for (const row of setups) {
      row.setup!.market = market;
      if (reading) row.setup!.switchOn = reading.on;
    }
    return this.store.saveScan(hour, { universe: rows, market: reading });
  }

  /**
   * QQQ on NYSE trading days: the last 21 completed daily candles for the AI
   * backdrop, and every completed close in the last 100 days for the market
   * switch's 50-day average. Empty when unavailable, which keeps the switch off.
   */
  private async indexDaily(
    asOf: Date,
  ): Promise<{ bars: PaperBar[] | null; closes: number[] }> {
    try {
      const candles = (
        await this.tokens.getCanonicalCandles(MARKET_INDEX_ASSET, {
          interval: '1D',
          from: Math.floor((+asOf - 100 * DAY) / 1000),
          to: Math.floor(+asOf / 1000),
        })
      )
        .filter((c) => isNyseTradingDay(+c.timestamp))
        .sort((a, b) => +a.timestamp - +b.timestamp);
      const closes = candles
        .filter((c) => +c.timestamp + DAY <= +asOf)
        .map((c) => c.close);
      let bars: PaperBar[] | null = null;
      try {
        bars = history(candles, +asOf);
      } catch {
        bars = null;
      }
      return { bars, closes };
    } catch {
      return { bars: null, closes: [] };
    }
  }

  /**
   * Candles for one review. A stock mapped to the Tokens stock-market feed is
   * read from `/price-chart` and kept to NYSE sessions; outside the regular
   * session it waits for the open instead of reporting a data error. Other
   * assets, and a mapped stock whose chart is not session-shaped (Tokens fell
   * back to another source), use the traded mint's on-chain candles at any hour.
   * A failed stock-feed request is an error rather than a silent switch to
   * token candles, so a feed outage cannot open positions while markets are shut.
   */
  async reviewBars(
    asset: string,
    mint: string,
    stockMapped: boolean,
    asOf: Date,
  ): Promise<ReviewBars> {
    const window = (interval: '1H' | '1D', span: number) => ({
      interval,
      from: Math.floor((+asOf - span) / 1000),
      to: Math.floor(+asOf / 1000),
    });
    if (stockMapped) {
      const hourly = stockSessionBars(
        await this.tokens.getCanonicalCandles(
          asset,
          window('1H', 10 * DAY),
          mint,
        ),
        'hourly',
      );
      if (hourly) {
        const session = usMarketSession(asOf);
        if (!session.regular)
          return {
            source: 'stock',
            session: session.state,
            dropped: hourly.dropped,
            candles: null,
          };
        const daily = stockSessionBars(
          await this.tokens.getCanonicalCandles(
            asset,
            window('1D', 65 * DAY),
            mint,
          ),
          'daily',
        );
        if (daily)
          return {
            source: 'stock',
            session: session.state,
            dropped: hourly.dropped + daily.dropped,
            candles: { daily: daily.bars, hourly: hourly.bars },
          };
      }
    }
    const [daily, hourly] = await Promise.all([
      this.tokens.getOHLCV(asset, {
        mint,
        timeframe: '1D',
        start: new Date(+asOf - 65 * DAY),
        end: asOf,
      }),
      this.tokens.getOHLCV(asset, {
        mint,
        timeframe: '1H',
        start: new Date(+asOf - 10 * DAY),
        end: asOf,
      }),
    ]);
    return { source: 'token', dropped: 0, candles: { daily, hourly } };
  }
}

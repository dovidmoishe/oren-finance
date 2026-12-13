import type { AssetRef } from '../../types/strategies';
import type { SessionClose } from '../coingecko/coingecko.client';
import { isNyseTradingDay } from '../paper/market-data';
import { lastClosedSession, readPrices } from './run-prices';
import { INDEX_REF, type StrategyMarket } from './strategy-market';

const DAY = 86_400_000;
const day = (iso: string) => Date.parse(iso);

/** Trading sessions ending on `last`, oldest first. */
function sessions(last: number, n = 30): SessionClose[] {
  const out: SessionClose[] = [];
  for (let d = last; out.length < n; d -= DAY)
    if (isNyseTradingDay(d)) out.unshift({ session: d, close: 100 });
  return out;
}

/** The network edge: series by coin id or asset id, with their sessions. */
class Market implements StrategyMarket {
  reads: { assetId: string; coingeckoId?: string }[] = [];
  series: Record<string, SessionClose[]> = {};
  closes(): Promise<number[]> {
    return Promise.reject(new Error('use sessionCloses'));
  }
  sessionCloses(ref: { assetId: string; coingeckoId?: string }) {
    this.reads.push(ref);
    return Promise.resolve(this.series[ref.coingeckoId ?? ref.assetId] ?? []);
  }
  quote(): never {
    throw new Error('not used');
  }
  regular() {
    return true;
  }
}

const tokenRef: AssetRef = {
  assetId: 'nvidia',
  mint: 'nvda-traded',
  coingeckoId: 'nvidia-xstock',
  price: {
    mode: 'coingecko_token',
    coingeckoId: 'nvidia-xstock',
    mint: 'xs-nvda',
    pinnedAt: '2026-12-01T00:00:00.000Z',
  },
};
// Tuesday 2026-12-08, 15:00 UTC: in the regular session, Monday is the last closed one.
const NOW = new Date('2026-12-08T15:00:00Z');

describe('lastClosedSession', () => {
  it('is the trading day before today in New York, skipping weekends and holidays', () => {
    expect(lastClosedSession(NOW)).toBe(day('2026-12-07'));
    // Monday: Friday's close.
    expect(lastClosedSession(new Date('2026-12-07T15:00:00Z'))).toBe(
      day('2026-12-04'),
    );
    // Friday after Thanksgiving (Thursday 2026-11-26): Wednesday's close.
    expect(lastClosedSession(new Date('2026-11-27T15:00:00Z'))).toBe(
      day('2026-11-25'),
    );
  });
});

describe('readPrices', () => {
  it('reads only the pinned coin and records what each decision read', async () => {
    const market = new Market();
    market.series['nvidia-xstock'] = sessions(day('2026-12-07'));
    market.series[INDEX_REF.coingeckoId] = sessions(day('2026-12-07'));
    // A stale coingeckoId on the ref must not be read in place of the pinned one.
    const ref = { ...tokenRef, coingeckoId: 'nvidia-ondo' };
    const prices = await readPrices(
      market,
      { assets: ['NVDA'] },
      { NVDA: ref },
      NOW,
    );
    expect(prices.missing).toEqual([]);
    expect(market.reads[0]).toEqual({
      assetId: 'nvidia',
      coingeckoId: 'nvidia-xstock',
    });
    expect(prices.inputs).toEqual([
      {
        asset: 'NVDA',
        role: 'asset',
        source: 'coingecko_token',
        coingeckoId: 'nvidia-xstock',
        mint: 'xs-nvda',
        sessions: 30,
        lastSession: '2026-12-07',
        lastClose: 100,
      },
      expect.objectContaining({
        asset: 'QQQ',
        role: 'index',
        source: 'coingecko_etf',
        lastSession: '2026-12-07',
      }),
    ]);
  });

  it('skips a token-priced decision when an asset or the index is behind the last close', async () => {
    const market = new Market();
    market.series['nvidia-xstock'] = sessions(day('2026-12-04'));
    market.series[INDEX_REF.coingeckoId] = sessions(day('2026-12-04'));
    const prices = await readPrices(
      market,
      { assets: ['NVDA'] },
      { NVDA: tokenRef },
      NOW,
    );
    expect(prices.missing).toEqual(['NVDA', INDEX_REF.assetId]);
    expect(prices.error).toBe('StalePricesError');
    expect(prices.closes.NVDA).toEqual([]);
    // The stale read is still on record, with its date.
    expect(prices.inputs[0].lastSession).toBe('2026-12-04');
  });

  it('keeps stock-priced agents deciding on the closes they always read', async () => {
    const market = new Market();
    market.series.nvidia = sessions(day('2026-12-04'));
    market.series[INDEX_REF.coingeckoId] = sessions(day('2026-12-04'));
    const prices = await readPrices(
      market,
      { assets: ['NVDA'] },
      { NVDA: { assetId: 'nvidia', mint: 'nvda-traded' } },
      NOW,
    );
    expect(prices.missing).toEqual([]);
    expect(prices.inputs[0]).toMatchObject({
      source: 'stock_feed',
      mint: 'nvda-traded',
      lastSession: '2026-12-04',
    });
  });

  it('waits when the market cannot date its closes for a token-priced agent', async () => {
    const undated: StrategyMarket = {
      closes: () => Promise.resolve([1, 2, 3]),
      quote: () => Promise.reject(new Error('not used')),
      regular: () => true,
    };
    const prices = await readPrices(
      undated,
      { assets: ['NVDA'] },
      { NVDA: tokenRef },
      NOW,
    );
    expect(prices.missing).toEqual(['NVDA', INDEX_REF.assetId]);
  });
});

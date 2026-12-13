import type { CoinGeckoClient } from '../coingecko/coingecko.client';
import type { TokensService } from '../tokens/tokens.service';
import type { TokensStrategyMarket } from './market';
import { StrategyPriceSources } from './price-sources';
import {
  pinnedRefs,
  StrategyTestData,
  TestDataError,
} from './strategy-test-data';

describe('StrategyTestData', () => {
  const coins: Record<string, string> = {
    'nvda-on': 'nvidia-ondo',
    'xs-nvda': 'nvidia-xstock',
    'aapl-on': 'apple-ondo',
  };
  const lookups: string[] = [];
  const coingecko = {
    configured: true,
    coinIdByContract: (_: string, mint: string) => {
      lookups.push(mint);
      return Promise.resolve(coins[mint] ?? null);
    },
  };
  const market = {
    resolve: (tickers: string[]) =>
      Promise.resolve(
        Object.fromEntries(
          tickers
            .filter((t) => t !== 'NOPE')
            .map((t) => [
              t,
              { assetId: t.toLowerCase(), mint: `${t.toLowerCase()}-on` },
            ]),
        ),
      ),
    sessionCloses: jest.fn<
      Promise<{ session: number; close: number }[]>,
      [unknown, Date, number]
    >(() => Promise.resolve([{ session: 0, close: 1 }])),
  };
  const tokens = {
    getVariants: (id: string) =>
      Promise.resolve([
        { tradable: true, mint: `${id}-on`, liquidity: 9 },
        { tradable: true, mint: `xs-${id}`, liquidity: 5 },
        { tradable: false, mint: `dead-${id}`, liquidity: 1 },
      ]),
  };
  // Fakes for the network edges; each implements only what the loader calls.
  const prices = new StrategyPriceSources(
    market as unknown as TokensStrategyMarket,
    tokens as unknown as TokensService,
    coingecko as unknown as CoinGeckoClient,
  );
  const data = new StrategyTestData(
    market as unknown as TokensStrategyMarket,
    prices,
    coingecko as unknown as CoinGeckoClient,
  );
  const NOW = new Date('2026-12-10T15:00:00Z');
  const pin = async (tickers: string[], mode?: 'stock' | 'coingecko_token') =>
    Object.fromEntries(
      (await data.pin(tickers, mode, NOW)).sources.map((s) => [s.asset, s]),
    );

  it('uses the reviewed list for ETFs and contract lookups for stocks', async () => {
    lookups.length = 0;
    const sources = await pin(['QQQ', 'NVDA', 'AAPL', 'AMD']);
    expect(sources.QQQ).toEqual({
      asset: 'QQQ',
      source: 'coingecko',
      coingeckoId: 'nasdaq-xstock',
      mint: null,
      sessionsBefore: 0,
      assetId: 'qqq',
      pinnedAt: NOW.toISOString(),
    });
    // The traded token is listed too, but the xStock is preferred.
    expect(sources.NVDA).toMatchObject({
      asset: 'NVDA',
      source: 'coingecko',
      coingeckoId: 'nvidia-xstock',
      mint: 'xs-nvda',
    });
    // Without an xStock, the first coin found.
    expect(sources.AAPL).toMatchObject({
      coingeckoId: 'apple-ondo',
      mint: 'aapl-on',
    });
    expect(lookups).toEqual([
      'nvda-on',
      'xs-nvda',
      'aapl-on',
      'xs-aapl',
      'amd-on',
      'xs-amd',
    ]);
    // No coin anywhere: the stock feed, labelled.
    expect(sources.AMD).toMatchObject({
      source: 'tokens',
      coingeckoId: null,
      fallback: true,
    });
  });

  it('refuses the stock-feed fallback in token price mode, as an agent would', async () => {
    await expect(
      data.pin(['NVDA', 'AMD'], 'coingecko_token', NOW),
    ).rejects.toThrow(
      new TestDataError('CoinGecko lists no token price for AMD'),
    );
  });

  it('reads stocks from the stock feed in stock price mode, without a fallback warning', async () => {
    const sources = await pin(['NVDA'], 'stock');
    expect(sources.NVDA).toMatchObject({
      source: 'tokens',
      coingeckoId: null,
      mint: 'nvda-on',
    });
    const out = await data.load(
      ['NVDA'],
      [10],
      NOW,
      pinnedRefs(['NVDA'], Object.values(sources)),
    );
    expect(out.warnings).toEqual([]);
  });

  it('replays the pinned coin even after CoinGecko lists a different one', async () => {
    const pinned = await data.pin(['AAPL'], 'coingecko_token', NOW);
    coins['xs-aapl'] = 'apple-xstock';
    try {
      market.sessionCloses.mockClear();
      await data.load(
        ['AAPL'],
        [10],
        NOW,
        pinnedRefs(['AAPL'], pinned.sources),
      );
      expect(market.sessionCloses.mock.calls[0][0]).toEqual({
        assetId: 'aapl',
        coingeckoId: 'apple-ondo',
      });
    } finally {
      delete coins['xs-aapl'];
    }
  });

  it('resolves again for a test saved before sources were pinned', () => {
    expect(
      pinnedRefs(
        ['NVDA'],
        [
          {
            asset: 'NVDA',
            source: 'coingecko',
            coingeckoId: 'nvidia-xstock',
            mint: 'xs-nvda',
            sessionsBefore: 0,
          },
        ],
      ),
    ).toBeNull();
  });

  it('labels the fallback and counts warm-up sessions', async () => {
    const out = await data.load(['AMD'], [10], new Date());
    expect(out.warnings).toEqual([
      "CoinGecko lists no coin for AMD's tokens, so its prices come from the Tokens stock feed instead.",
    ]);
    expect(out.sources[0].sessionsBefore).toBe(1);
    expect(out.indexSource).toMatchObject({
      asset: 'QQQ',
      source: 'coingecko',
    });
  });

  it('reads a past window as of its last close, with the warm-up before it', async () => {
    const DAY = 86_400_000;
    const first = Date.parse('2026-03-02');
    const last = Date.parse('2026-03-06');
    market.sessionCloses.mockClear();
    await data.load(['QQQ'], [first, last], new Date('2026-12-10'));
    const [, asOf, count] = market.sessionCloses.mock.calls[0];
    expect(+asOf).toBe(last + DAY + 3_600_000);
    expect(count).toBe(300 + 2 + 5);
  });

  it('names the first date when prices start after the window does', async () => {
    const first = Date.parse('2025-01-02');
    market.sessionCloses.mockImplementationOnce(() =>
      Promise.resolve([{ session: Date.parse('2025-06-30'), close: 1 }]),
    );
    await expect(
      data.load(['QQQ'], [first], new Date('2026-12-10')),
    ).rejects.toThrow(
      new TestDataError(
        'Prices for QQQ start on 2025-06-30. Pick a window from then on.',
      ),
    );
  });

  it('refuses an unknown ticker', async () => {
    await expect(data.pin(['NOPE'], undefined, NOW)).rejects.toBeInstanceOf(
      TestDataError,
    );
  });
});

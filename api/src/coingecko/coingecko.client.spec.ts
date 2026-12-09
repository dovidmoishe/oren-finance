import type { AppEnv } from '../config/env.schema';
import { TokensStrategyMarket } from '../strategies/market';
import type { JupiterClient } from '../execution/jupiter/jupiter.client';
import type { TokensService } from '../tokens/tokens.service';
import {
  CoinGeckoClient,
  CoinGeckoUnavailableError,
  sessionCloses,
} from './coingecko.client';

const at = (iso: string) => Date.parse(iso);

describe('sessionCloses', () => {
  it('closes each NYSE session with the next 00:00 UTC price', () => {
    const closes = sessionCloses([
      [at('2026-11-26T00:00:00Z'), 600], // closes Wed 25 Nov
      [at('2026-11-27T00:00:00Z'), 601], // Thanksgiving: no session
      [at('2026-11-28T00:00:00Z'), 602], // closes Fri 27 Nov
      [at('2026-11-29T00:00:00Z'), 603], // Saturday
      [at('2026-11-30T00:00:00Z'), 604], // Sunday
      [at('2026-12-01T00:00:30Z'), 605], // closes Mon 30 Nov, a little late
      [at('2026-12-01T17:42:00Z'), 999], // the live point
    ]);
    expect(closes).toEqual([
      { session: at('2026-11-25T00:00:00Z'), close: 600 },
      { session: at('2026-11-27T00:00:00Z'), close: 602 },
      { session: at('2026-11-30T00:00:00Z'), close: 605 },
    ]);
  });

  it('drops unusable prices', () => {
    expect(
      sessionCloses([
        [at('2026-11-26T00:00:00Z'), 0],
        [at('2026-11-25T00:00:00Z'), Number.NaN],
      ]),
    ).toEqual([]);
  });
});

describe('CoinGeckoClient', () => {
  const env = (key?: string, base = 'https://pro-api.coingecko.com/api/v3') =>
    ({ COINGECKO_API_KEY: key, COINGECKO_BASE_URL: base }) as AppEnv;
  afterEach(() => jest.restoreAllMocks());

  it('needs a key', async () => {
    const client = new CoinGeckoClient(env());
    expect(client.configured).toBe(false);
    await expect(
      client.priceRange('nasdaq-xstock', new Date(0), new Date(1)),
    ).rejects.toBeInstanceOf(CoinGeckoUnavailableError);
  });

  it('sends the pro header and reads prices', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          prices: [
            [1, 2],
            ['x', 3],
          ],
        }),
      ),
    );
    const prices = await new CoinGeckoClient(env('k')).priceRange(
      'nasdaq-xstock',
      new Date(1_000_000),
      new Date(2_000_000),
    );
    expect(prices).toEqual([[1, 2]]);
    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(String(url)).toBe(
      'https://pro-api.coingecko.com/api/v3/coins/nasdaq-xstock/market_chart/range?vs_currency=usd&from=1000&to=2000',
    );
    expect(init.headers).toMatchObject({ 'x-cg-pro-api-key': 'k' });
  });

  it('uses the demo header on the public host and reports errors', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response('{}', { status: 429 }));
    await expect(
      new CoinGeckoClient(
        env('k', 'https://api.coingecko.com/api/v3'),
      ).priceRange('nasdaq-xstock', new Date(0), new Date(1)),
    ).rejects.toThrow('CoinGecko returned 429');
    expect((fetchMock.mock.calls[0][1] as RequestInit).headers).toMatchObject({
      'x-cg-demo-api-key': 'k',
    });
  });
});

describe('TokensStrategyMarket with CoinGecko', () => {
  const equity = (id: string, source: string) => ({
    id,
    canonicalMarketSource: source,
    variants: [{ tradable: true, mint: `${id}-mint`, liquidity: 1 }],
  });
  const tokens = {
    searchStocks: (q: string) =>
      Promise.resolve([
        {
          id: q === 'QQQ' ? 'invesco-qqq' : q === 'AAPL' ? 'apple' : 'other',
          ticker: q,
        },
      ]),
    getStock: (id: string) =>
      Promise.resolve(
        equity(id, id === 'apple' ? 'clickhouse_stock' : 'coingecko'),
      ),
    getCanonicalCandles: jest.fn(),
  } as unknown as TokensService;

  it('prices listed ETFs from CoinGecko and skips unlisted ones', async () => {
    const coingecko = new CoinGeckoClient({
      COINGECKO_API_KEY: 'k',
      COINGECKO_BASE_URL: 'https://pro-api.coingecko.com/api/v3',
    } as AppEnv);
    const market = new TokensStrategyMarket(
      tokens,
      {} as JupiterClient,
      coingecko,
    );
    const refs = await market.resolve(['QQQ', 'AAPL', 'ARKK']);
    expect(refs.QQQ).toEqual({
      assetId: 'invesco-qqq',
      mint: 'invesco-qqq-mint',
      coingeckoId: 'nasdaq-xstock',
    });
    expect(refs.AAPL).toEqual({ assetId: 'apple', mint: 'apple-mint' });
    expect(refs.ARKK).toBeUndefined();

    jest.spyOn(coingecko, 'priceRange').mockResolvedValue([
      [at('2026-12-01T00:00:00Z'), 600],
      [at('2026-12-02T00:00:00Z'), 601],
      [at('2026-12-03T00:00:00Z'), 602],
    ]);
    // On Wed 2 Dec at 15:00 UTC, Tuesday's close is known and Wednesday's is not.
    await expect(
      market.closes(refs.QQQ, new Date('2026-12-02T15:00:00Z'), 300),
    ).resolves.toEqual([600, 601]);
  });

  it('refuses to start runs without a CoinGecko key, since every run reads the index there', async () => {
    const market = new TokensStrategyMarket(
      tokens,
      {} as JupiterClient,
      new CoinGeckoClient({ COINGECKO_BASE_URL: 'x' } as AppEnv),
    );
    await expect(market.resolve(['QQQ', 'AAPL'])).rejects.toThrow(
      'Strategy prices are not available right now',
    );
  });
});

describe('CoinGeckoClient.coinIdByContract', () => {
  const env = (key: string) =>
    ({
      COINGECKO_API_KEY: key,
      COINGECKO_BASE_URL: 'https://pro-api.coingecko.com/api/v3',
    }) as AppEnv;
  afterEach(() => jest.restoreAllMocks());

  it('finds a tokenized stock by its Solana mint and caches the answer', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ id: 'nvidia-xstock' })));
    const client = new CoinGeckoClient(env('k'));
    expect(await client.coinIdByContract('solana', 'XsNvda')).toBe(
      'nvidia-xstock',
    );
    expect(await client.coinIdByContract('solana', 'XsNvda')).toBe(
      'nvidia-xstock',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = (fetchMock.mock.calls[0][0] as URL).toString();
    expect(url).toMatch(
      /^https:\/\/pro-api\.coingecko\.com\/api\/v3\/coins\/solana\/contract\/XsNvda\?/,
    );
    expect(url).toContain('market_data=false');
  });

  it('returns null for an unlisted contract and other errors throw', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response('{}', { status: 404 }))
      .mockResolvedValueOnce(new Response('{}', { status: 500 }));
    const client = new CoinGeckoClient(env('k'));
    expect(await client.coinIdByContract('solana', 'Unknown')).toBeNull();
    // A miss is cached for a while.
    expect(await client.coinIdByContract('solana', 'Unknown')).toBeNull();
    await expect(client.coinIdByContract('solana', 'Other')).rejects.toThrow(
      'CoinGecko returned 500',
    );
  });
});

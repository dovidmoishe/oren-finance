import type { AppEnv } from '../config/env.schema';
import { USDC_MINT } from '../config/constants';
import type { TokenizedEquity } from '../../types';
import { CoinGeckoClient } from './coingecko.client';
import { coinForStock } from './stock-coins';

const env = {
  COINGECKO_API_KEY: 'key',
  COINGECKO_BASE_URL: 'https://pro-api.coingecko.com/api/v3',
} as AppEnv;

describe('CoinGeckoClient.marketQuotes', () => {
  afterEach(() => jest.restoreAllMocks());

  it('reads live market data and leaves unknown numbers undefined', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          'nvidia-xstock': {
            usd: 132.44,
            usd_market_cap: 126_747_859.8,
            usd_24h_vol: 'n/a',
            usd_24h_change: 1.51,
            last_updated_at: 1_796_850_797,
          },
          'broken-xstock': { usd: 0 },
        }),
      ),
    );
    const quotes = await new CoinGeckoClient(env).marketQuotes([
      'nvidia-xstock',
      'broken-xstock',
      'missing-xstock',
    ]);
    expect(quotes).toEqual({
      'nvidia-xstock': {
        priceUsd: 132.44,
        change24hPct: 1.51,
        volume24hUsd: undefined,
        marketCapUsd: 126_747_859.8,
        updatedAt: new Date(1_796_850_797_000),
      },
    });
    const url = fetchMock.mock.calls[0][0] as URL;
    expect(url.pathname).toBe('/api/v3/simple/price');
    expect(url.searchParams.get('ids')).toBe(
      'nvidia-xstock,broken-xstock,missing-xstock',
    );
  });

  it('asks for nothing when there are no ids', async () => {
    const fetchMock = jest.spyOn(global, 'fetch');
    await expect(new CoinGeckoClient(env).marketQuotes([])).resolves.toEqual(
      {},
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('coinForStock', () => {
  const variant = (
    mint: string,
    liquidity: number,
    tradable = true,
  ): TokenizedEquity => ({
    mint,
    symbol: mint,
    name: mint,
    liquidity,
    tradable,
  });
  const lookup = (ids: Record<string, string>) => ({
    coinIdByContract: jest.fn((_: string, mint: string) =>
      Promise.resolve(ids[mint] ?? null),
    ),
  });

  it('prefers an xStock over a more liquid token', async () => {
    const coingecko = lookup({
      big: 'nvidia-backpack',
      small: 'nvidia-xstock',
    });
    await expect(
      coinForStock(coingecko, [variant('big', 9), variant('small', 1)]),
    ).resolves.toEqual({ id: 'nvidia-xstock', mint: 'small' });
  });

  it('falls back to the first listed token, most liquid first', async () => {
    const coingecko = lookup({ a: 'coin-a', b: 'coin-b' });
    await expect(
      coinForStock(coingecko, [variant('a', 1), variant('b', 5)]),
    ).resolves.toEqual({ id: 'coin-b', mint: 'b' });
  });

  it('skips USDC and untradable tokens, and returns null when none is listed', async () => {
    const coingecko = lookup({});
    await expect(
      coinForStock(coingecko, [variant(USDC_MINT, 9), variant('x', 1, false)]),
    ).resolves.toBeNull();
    expect(coingecko.coinIdByContract).not.toHaveBeenCalled();
  });

  it('tries the preferred mint first', async () => {
    const coingecko = lookup({ traded: 'coin-traded', other: 'coin-other' });
    await expect(
      coinForStock(coingecko, [variant('other', 9)], 'traded'),
    ).resolves.toEqual({ id: 'coin-traded', mint: 'traded' });
  });
});

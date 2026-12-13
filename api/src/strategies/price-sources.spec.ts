import type { CoinGeckoClient } from '../coingecko/coingecko.client';
import type { TokensService } from '../tokens/tokens.service';
import type { TokensStrategyMarket } from './market';
import { priceModeOf, runPriceSources } from './price-modes';
import { PriceSourceError, StrategyPriceSources } from './price-sources';

describe('StrategyPriceSources.forRun', () => {
  const coins: Record<string, string> = { 'xs-nvidia': 'nvidia-xstock' };
  const market = {
    resolve: (tickers: string[]) =>
      Promise.resolve(
        Object.fromEntries(
          tickers.map((t) => [
            t,
            { assetId: t.toLowerCase(), mint: `${t.toLowerCase()}-traded` },
          ]),
        ),
      ),
  };
  const tokens = {
    getVariants: (id: string) =>
      Promise.resolve([
        { tradable: true, mint: `${id}-traded`, liquidity: 9 },
        { tradable: true, mint: `xs-${id}`, liquidity: 5 },
      ]),
  };
  const coingecko = {
    coinIdByContract: (_: string, mint: string) =>
      Promise.resolve(coins[mint] ?? null),
  };
  // Fakes for the network edges only.
  const prices = new StrategyPriceSources(
    market as unknown as TokensStrategyMarket,
    tokens as unknown as TokensService,
    coingecko as unknown as CoinGeckoClient,
  );
  const now = new Date('2026-12-08T15:00:00Z');

  it('starts stock-priced agents exactly as before', async () => {
    const refs = await prices.forRun(['NVIDIA'], 'stock', now);
    expect(refs).toEqual({
      NVIDIA: { assetId: 'nvidia', mint: 'nvidia-traded' },
    });
    expect(priceModeOf(refs)).toBe('stock');
  });

  it('pins a token-priced agent to its coin, keeping the traded token for fills', async () => {
    const refs = await prices.forRun(['NVIDIA', 'QQQ'], 'coingecko_token', now);
    expect(refs.NVIDIA).toEqual({
      assetId: 'nvidia',
      mint: 'nvidia-traded',
      coingeckoId: 'nvidia-xstock',
      price: {
        mode: 'coingecko_token',
        coingeckoId: 'nvidia-xstock',
        mint: 'xs-nvidia',
        pinnedAt: now.toISOString(),
      },
    });
    expect(refs.QQQ.price).toMatchObject({
      coingeckoId: 'nasdaq-xstock',
      mint: null,
    });
    expect(priceModeOf(refs)).toBe('coingecko_token');
    expect(runPriceSources(['NVIDIA'], refs)).toEqual([
      {
        asset: 'NVIDIA',
        role: 'asset',
        source: 'coingecko_token',
        coingeckoId: 'nvidia-xstock',
        mint: 'xs-nvidia',
        pinnedAt: now.toISOString(),
      },
      expect.objectContaining({ asset: 'QQQ', role: 'index' }),
    ]);
  });

  it('refuses a token-priced agent on a stock CoinGecko does not list', async () => {
    await expect(
      prices.forRun(['NVIDIA', 'AMD'], 'coingecko_token', now),
    ).rejects.toThrow(
      new PriceSourceError('CoinGecko lists no token price for AMD'),
    );
  });
});

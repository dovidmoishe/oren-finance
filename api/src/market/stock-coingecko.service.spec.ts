import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import {
  CoinGeckoUnavailableError,
  type CoinGeckoClient,
} from '../coingecko/coingecko.client';
import type { TokensService } from '../tokens/tokens.service';
import { StockCoinGeckoService } from './stock-coingecko.service';

function setup(options: { configured?: boolean } = {}) {
  const tokens = {
    getStock: jest.fn((id: string) =>
      Promise.resolve(
        id === 'sp500'
          ? { id, ticker: 'SPYX', price: 700 }
          : { id, ticker: 'NVDA', price: 130 },
      ),
    ),
    getVariants: jest.fn(() =>
      Promise.resolve([
        {
          mint: 'xs-mint',
          symbol: 'NVDAx',
          name: 'NVIDIA xStock',
          issuer: 'xStock',
          tradable: true,
        },
      ]),
    ),
  };
  const coingecko = {
    configured: options.configured ?? true,
    coinIdByContract: jest.fn(() => Promise.resolve('nvidia-xstock')),
    marketQuotes: jest.fn((ids: string[]) =>
      Promise.resolve(
        Object.fromEntries(
          ids.map((id) => [
            id,
            {
              priceUsd: id === 'sp500-xstock' ? 707 : 132.6,
              change24hPct: 1.5,
              updatedAt: new Date('2026-12-09T21:00:00Z'),
            },
          ]),
        ),
      ),
    ),
  };
  const service = new StockCoinGeckoService(
    tokens as unknown as TokensService,
    coingecko as unknown as CoinGeckoClient,
  );
  return { service, tokens, coingecko };
}

describe('StockCoinGeckoService', () => {
  it('prices the stock token on CoinGecko against the stock price', async () => {
    const { service } = setup();
    const quote = await service.quote('nvidia');
    expect(quote).toMatchObject({
      assetId: 'nvidia',
      coinId: 'nvidia-xstock',
      mint: 'xs-mint',
      symbol: 'NVDAx',
      issuer: 'xStock',
      priceUsd: 132.6,
      stockPriceUsd: 130,
      updatedAt: '2026-12-09T21:00:00.000Z',
      url: 'https://www.coingecko.com/en/coins/nvidia-xstock',
    });
    expect(quote.gapPct).toBeCloseTo(2, 5);
  });

  it('uses the reviewed xStock for ETFs, even under their xStock symbol', async () => {
    const { service, coingecko } = setup();
    const quote = await service.quote('sp500');
    expect(quote.coinId).toBe('sp500-xstock');
    expect(quote.mint).toBeUndefined();
    expect(coingecko.coinIdByContract).not.toHaveBeenCalled();
  });

  it('caches a quote for a minute', async () => {
    const { service, coingecko } = setup();
    await service.quote('nvidia');
    await service.quote('nvidia');
    expect(coingecko.marketQuotes).toHaveBeenCalledTimes(1);
  });

  it('is a 404 when CoinGecko lists no token for the stock', async () => {
    const { service, coingecko } = setup();
    coingecko.coinIdByContract.mockResolvedValue(null as never);
    await expect(service.quote('nvidia')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('is a 503 when CoinGecko is down or not set up', async () => {
    const down = setup();
    down.coingecko.marketQuotes.mockRejectedValue(
      new CoinGeckoUnavailableError('CoinGecko returned 500'),
    );
    await expect(down.service.quote('nvidia')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(() => setup({ configured: false }).service.quote('nvidia')).toThrow(
      ServiceUnavailableException,
    );
  });
});

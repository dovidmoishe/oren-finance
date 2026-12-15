import { ServiceUnavailableException } from '@nestjs/common';
import { CoinGeckoUnavailableError } from '../coingecko/coingecko.client';
import { StockNotOnCoinGeckoError } from './stock-coingecko.service';
import { TokenResearchService } from './token-research.service';

const XSTOCK = 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh';
const ONDO = 'ondoNVDAmint1111111111111111111111111111111';

function setup(coinId: string | null = 'nvidia-xstock') {
  const tokens = {
    getVariants: jest.fn().mockResolvedValue([
      { mint: ONDO, symbol: 'NVDAon', tradable: true, liquidity: 50 },
      { mint: XSTOCK, symbol: 'NVDAx', tradable: true, liquidity: 10 },
    ]),
  };
  const coingecko = {
    configured: true,
    coinIdByContract: jest.fn((_: string, mint: string) =>
      Promise.resolve(mint === XSTOCK ? coinId : null),
    ),
    tokenPools: jest.fn().mockResolvedValue([
      {
        address: 'pool',
        side: 'base',
        liquidityUsd: 1000,
        trades24h: { buys: 3, sells: 1 },
      },
    ]),
  };
  const quotes = {
    quote: jest.fn().mockResolvedValue({
      assetId: 'nvda',
      coinId: 'nvidia-xstock',
      priceUsd: 132,
      url: 'https://www.coingecko.com/en/coins/nvidia-xstock',
    }),
  };
  const service = new TokenResearchService(
    tokens as never,
    coingecko as never,
    quotes as never,
  );
  return { service, coingecko, quotes };
}

describe('TokenResearchService', () => {
  it('returns DEX data when the price feed is down, with its source and time', async () => {
    const { service, coingecko, quotes } = setup();
    quotes.quote.mockRejectedValueOnce(
      new ServiceUnavailableException('CoinGecko is unavailable'),
    );
    const research = await service.research('nvda');
    expect(research.market).toEqual({
      status: 'unavailable',
      reason: 'CoinGecko is unavailable',
    });
    expect(research.dex).toMatchObject({
      status: 'ok',
      mint: XSTOCK,
      symbol: 'NVDAx',
      source: 'CoinGecko onchain DEX pools (GeckoTerminal)',
      liquidityUsd: 1000,
      buyShare24h: 0.75,
    });
    expect(
      research.dex.status === 'ok' && Date.parse(research.dex.fetchedAt),
    ).toBeGreaterThan(0);
    // The CoinGecko-listed xStock wins over the more liquid Ondo token.
    expect(coingecko.tokenPools).toHaveBeenCalledWith(XSTOCK);
  });

  it('falls back to the most liquid token when CoinGecko lists no coin', async () => {
    const { service, coingecko, quotes } = setup(null);
    quotes.quote.mockRejectedValueOnce(new StockNotOnCoinGeckoError());
    const research = await service.research('nvda');
    expect(research.market).toMatchObject({ status: 'unavailable' });
    expect(coingecko.tokenPools).toHaveBeenCalledWith(ONDO);
  });

  it('caches a token without pools but retries after a provider error', async () => {
    const { service, coingecko } = setup();
    coingecko.tokenPools
      .mockRejectedValueOnce(new CoinGeckoUnavailableError('down'))
      .mockResolvedValueOnce([]);
    expect((await service.research('nvda')).dex).toEqual({
      status: 'unavailable',
      reason: 'CoinGecko DEX data is unavailable',
    });
    const none = {
      status: 'unavailable',
      reason: 'CoinGecko lists no DEX pools for this token',
    };
    expect((await service.research('nvda')).dex).toEqual(none);
    expect((await service.research('nvda')).dex).toEqual(none);
    expect(coingecko.tokenPools).toHaveBeenCalledTimes(2);
  });
});

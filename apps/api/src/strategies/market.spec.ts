import { StrategyPriceSources } from './price-sources';
import { StrategyTestData } from './strategy-test-data';

import type { CoinGeckoClient } from '../coingecko/coingecko.client';
import type { JupiterClient } from '../execution/jupiter/jupiter.client';
import type { TokensService } from '../tokens/tokens.service';
import { TokensStrategyMarket } from './market';
import { QuoteUnavailableError } from './strategy-market';

describe('TokensStrategyMarket quotes', () => {
  it('turns any Jupiter failure into QuoteUnavailableError, without the provider message', async () => {
    // Catches a Jupiter error reaching the runner as itself: the runner holds
    // only on QuoteUnavailableError, so a 429 would go through the job's
    // retries and pause the run for the user instead of waiting it out.
    const jupiter = {
      getQuote: () =>
        Promise.reject(
          new Error('429 from https://api.jup.ag/quote?api-key=secret'),
        ),
    } as unknown as JupiterClient;
    const market = new TokensStrategyMarket(
      {} as TokensService,
      jupiter,
      {} as CoinGeckoClient,
    );
    const failure = await market
      .quote('QQQxMint', 'sell', 10n)
      .catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(QuoteUnavailableError);
    expect(failure).toMatchObject({ source: 'Error', mint: 'QQQxMint' });
    expect(JSON.stringify([failure, `${String(failure)}`])).not.toMatch(
      /jup\.ag|secret/,
    );
  });
});

it('pins a tradable token without stock candles for replay and paper runs without admitting it to stock mode', async () => {
  const variant = { mint: 'solana-token', tradable: true, liquidity: 20 };
  const tokens = {
    searchStocks: () => Promise.resolve([{ ticker: 'NEW', id: 'new' }]),
    getStock: () => Promise.resolve({ id: 'new', variants: [variant] }),
    getVariants: () => Promise.resolve([variant]),
  } as unknown as TokensService;
  const gecko = {
    configured: true,
    coinIdByContract: (_chain: string, mint: string) =>
      Promise.resolve(mint === variant.mint ? 'new-xstock' : null),
  } as unknown as CoinGeckoClient;
  const market = new TokensStrategyMarket(tokens, {} as JupiterClient, gecko);
  const prices = new StrategyPriceSources(market, tokens, gecko);
  const history = new StrategyTestData(market, prices, gecko);
  const now = new Date('2026-12-11T15:00:00Z');
  expect(await market.resolve(['NEW'])).toEqual({});
  const run = await prices.forRun(['NEW'], 'coingecko_token', now);
  expect(run.NEW?.price).toMatchObject({
    mint: variant.mint,
    coingeckoId: 'new-xstock',
  });
  const replay = await history.pin(['NEW'], 'coingecko_token', now);
  expect(replay.refs.NEW.coingeckoId).toBe(run.NEW.price?.coingeckoId);
  await expect(history.pin(['NEW'], 'stock', now)).rejects.toThrow();
  expect(await prices.forRun(['NEW'], 'stock', now)).toEqual({});
});

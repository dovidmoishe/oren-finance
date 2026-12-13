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

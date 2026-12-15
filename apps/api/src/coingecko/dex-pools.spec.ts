import { parseTokenPools, summarizeDexActivity } from './dex-pools';

const MINT = 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

function pool(
  address: string,
  base: string,
  quote: string,
  attributes: Record<string, unknown>,
) {
  return {
    id: `solana_${address}`,
    type: 'pool',
    attributes: { address, ...attributes },
    relationships: {
      base_token: { data: { id: `solana_${base}`, type: 'token' } },
      quote_token: { data: { id: `solana_${quote}`, type: 'token' } },
      dex: { data: { id: 'raydium-clmm', type: 'dex' } },
    },
  };
}

const body = {
  data: [
    pool('base-pool', MINT, USDC, {
      name: 'NVDAx / USDC',
      reserve_in_usd: '1200000.5',
      volume_usd: { h1: '1000', h24: '50000' },
      transactions: {
        h1: { buys: 3, sells: 1, buyers: 3, sellers: 1 },
        h24: { buys: 60, sells: 40, buyers: 30, sellers: 20 },
      },
    }),
    // Our token is the quote: a GeckoTerminal "buy" of USDC sells NVDAx.
    pool('quote-pool', USDC, MINT, {
      reserve_in_usd: '300000',
      volume_usd: { h24: 'not-a-number' },
      transactions: { h24: { buys: 10, sells: 30 } },
    }),
    pool('other-pool', USDC, 'So11111111111111111111111111111111111111112', {
      reserve_in_usd: '9e9',
      transactions: { h24: { buys: 999, sells: 999 } },
    }),
    { broken: true },
  ],
};

describe('parseTokenPools', () => {
  it('counts swaps from our token side and drops pools for other tokens', () => {
    const pools = parseTokenPools(body, MINT);
    expect(pools?.map((p) => [p.address, p.side, p.trades24h])).toEqual([
      ['base-pool', 'base', { buys: 60, sells: 40 }],
      ['quote-pool', 'quote', { buys: 30, sells: 10 }],
    ]);
    // A malformed volume is unknown, never zero.
    expect(pools?.[1].volume24hUsd).toBeUndefined();
    expect(parseTokenPools({ data: 'nope' }, MINT)).toBeNull();
  });
});

describe('summarizeDexActivity', () => {
  it('sums known values, leaves unknown ones out and ranks the deepest pools', () => {
    const summary = summarizeDexActivity(parseTokenPools(body, MINT) ?? []);
    expect(summary).toMatchObject({
      poolCount: 2,
      liquidityUsd: 1_500_000.5,
      volume24hUsd: 50_000,
      trades1h: { buys: 3, sells: 1 },
      trades24h: { buys: 90, sells: 50 },
      buyShare24h: 90 / 140,
    });
    expect(summary.topPools.map((p) => p.address)).toEqual([
      'base-pool',
      'quote-pool',
    ]);
    expect(summarizeDexActivity([])).toEqual({
      poolCount: 0,
      liquidityUsd: undefined,
      volume24hUsd: undefined,
      trades1h: undefined,
      trades24h: undefined,
      buyShare24h: undefined,
      topPools: [],
    });
  });
});

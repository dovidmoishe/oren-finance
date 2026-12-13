import { agentToolRegistryForTest } from '../agent-tool.registry.testing';

const TESTER = 'did:privy:tester';
const USER = 'did:privy:user';
const INVESTORS = { investorTop10Pct: 41, whaleNetFlowPct: 0.4 };

function build(configured = true) {
  const holders = {
    configured,
    activity: jest.fn(
      (
        _stock: unknown,
        access: { investors: boolean } = { investors: false },
      ) =>
        Promise.resolve({
          available: true,
          assetId: 'nvda',
          ticker: 'NVDA',
          mint: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh',
          symbol: 'NVDAx',
          source: 'CoinGecko onchain data (beta)',
          holderCount: 238_591,
          holderGrowth7dPct: 1.5,
          holderGrowth30dPct: null,
          distribution: {
            top10Pct: 65.4,
            rank11to20Pct: 10,
            rank21to40Pct: 5,
            restPct: 19.6,
          },
          asOfDay: '2026-12-11',
          sourceUpdatedAt: '2026-12-11T10:40:35.000Z',
          dataQuality: 'partial',
          ...(access.investors && { investors: INVESTORS }),
        }),
    ),
  };
  const tokenResearch = {
    configured: true,
    research: jest.fn().mockResolvedValue({
      assetId: 'nvda',
      market: {
        status: 'ok',
        source: 'CoinGecko /simple/price',
        assetId: 'nvda',
        coinId: 'nvidia-xstock',
        symbol: 'NVDAx',
        priceUsd: 132.6,
        volume24hUsd: 4_200_000,
        updatedAt: '2026-12-11T10:40:00.000Z',
        stockPriceUsd: 130,
        gapPct: 2.0000001,
        url: 'https://www.coingecko.com/en/coins/nvidia-xstock',
      },
      dex: {
        status: 'unavailable',
        reason: 'CoinGecko DEX data is unavailable',
      },
    }),
  };
  const market = {
    getStock: jest.fn().mockResolvedValue({ id: 'nvda', ticker: 'NVDA' }),
  };
  const registry = agentToolRegistryForTest({
    market,
    intelligence: {
      getAnalysis: () => Promise.resolve({ ticker: 'NVDA', name: 'NVIDIA' }),
    },
    holders,
    tokenResearch,
    strategies: {
      env: { STRATEGY_USERS: [TESTER], STRATEGY_PAPER_ENABLED: true },
    },
  });
  return { registry, holders, tokenResearch };
}

const names = (
  registry: ReturnType<typeof build>['registry'],
  userId?: string,
) => registry.getSchemas({ userId }).map((schema) => schema.name);

describe('getHolderActivity', () => {
  it('is offered to any signed-in caller once CoinGecko is set up', () => {
    expect(names(build().registry, USER)).toContain('getHolderActivity');
    expect(names(build().registry)).not.toContain('getHolderActivity');
    expect(names(build(false).registry, TESTER)).not.toContain(
      'getHolderActivity',
    );
  });

  it('refuses an anonymous caller', async () => {
    const { registry, holders } = build();
    await expect(
      registry.dispatch('getHolderActivity', { assetIdOrTicker: 'NVDA' }, {}),
    ).rejects.toThrow();
    expect(holders.activity).not.toHaveBeenCalled();
  });

  it('gives ordinary users aggregates only and testers the investor read', async () => {
    const { registry } = build();
    const run = async (userId: string) =>
      (
        await registry.dispatch(
          'getHolderActivity',
          { assetIdOrTicker: 'NVDA' },
          { userId },
        )
      ).modelOutput;
    const user = await run(USER);
    expect(user).toMatchObject({
      token: 'NVDAx',
      holder_count: 238_591,
      holder_growth_7d_pct: 1.5,
      holder_growth_30d_pct: null,
      supply_share_pct: { top_10: 65.4 },
      data_quality: 'partial',
    });
    expect(user).not.toHaveProperty('observed_investors');
    expect(JSON.stringify(user)).toMatch(/not owners of company shares/);
    expect(await run(TESTER)).toMatchObject({
      observed_investors: INVESTORS,
    });
  });
});

describe('analyzeStock token research', () => {
  const run = (
    registry: ReturnType<typeof build>['registry'],
    userId?: string,
  ) =>
    registry.dispatch('analyzeStock', { assetIdOrTicker: 'NVDA' }, { userId });

  it('adds token market data for everyone and holder aggregates for signed-in users', async () => {
    const { registry } = build();
    const anonymous = (await run(registry)).modelOutput;
    expect(anonymous).not.toHaveProperty('holders');
    expect(anonymous).toMatchObject({
      token_market: {
        market: {
          price_usd: 132.6,
          stock_divergence_pct: 2,
          as_of: '2026-12-11T10:40:00.000Z',
          source: 'CoinGecko /simple/price',
        },
        dex: { unavailable: 'CoinGecko DEX data is unavailable' },
      },
    });
    const user = (await run(registry, USER)).modelOutput;
    expect(user).toMatchObject({ holders: { holder_count: 238_591 } });
    expect(user).not.toHaveProperty('holders.observed_investors');
    expect(user).toHaveProperty(
      'details',
      expect.stringMatching(/NVDAx on Solana.*top 10 hold 65\.4%/),
    );
  });

  it('keeps the technical read when token and holder data both fail', async () => {
    const { registry, holders, tokenResearch } = build();
    holders.activity.mockRejectedValueOnce(new Error('provider unavailable'));
    tokenResearch.research.mockRejectedValueOnce(new Error('busy'));
    const result = await run(registry, USER);
    expect(result.output).toEqual({ ticker: 'NVDA', name: 'NVIDIA' });
    expect(result.modelOutput).not.toHaveProperty('token_market');
  });
});

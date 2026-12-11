import { agentToolRegistryForTest } from '../agent-tool.registry.testing';

const TESTER = 'did:privy:tester';

function build(configured = true) {
  const holders = {
    configured,
    activity: jest.fn().mockResolvedValue({
      available: true,
      assetId: 'nvda',
      ticker: 'NVDA',
      mint: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh',
      symbol: 'NVDAx',
      source: 'CoinGecko onchain data (beta)',
      holderCount: 238_591,
      holderGrowth7dPct: 1.5,
      holderGrowth30dPct: null,
      distribution: null,
      asOfDay: '2026-12-11',
      sourceUpdatedAt: '2026-12-11T10:40:35.000Z',
      dataQuality: 'partial',
    }),
  };
  const market = {
    getStock: jest.fn().mockResolvedValue({ id: 'nvda', ticker: 'NVDA' }),
  };
  const registry = agentToolRegistryForTest({
    market,
    strategies: { env: { STRATEGY_USERS: [TESTER] }, holders },
  });
  return { registry, holders };
}

const names = (
  registry: ReturnType<typeof build>['registry'],
  userId?: string,
) => registry.getSchemas({ userId }).map((schema) => schema.name);

describe('getHolderActivity', () => {
  it('is offered to strategy testers only, and only when CoinGecko is set up', () => {
    expect(names(build().registry, TESTER)).toContain('getHolderActivity');
    expect(names(build().registry, 'did:privy:other')).not.toContain(
      'getHolderActivity',
    );
    expect(names(build().registry)).not.toContain('getHolderActivity');
    expect(names(build(false).registry, TESTER)).not.toContain(
      'getHolderActivity',
    );
  });

  it('refuses a caller who is not a tester', async () => {
    const { registry, holders } = build();
    await expect(
      registry.dispatch(
        'getHolderActivity',
        { assetIdOrTicker: 'NVDA' },
        { userId: 'did:privy:other' },
      ),
    ).rejects.toThrow();
    expect(holders.activity).not.toHaveBeenCalled();
  });

  it('gives the model the deterministic numbers and the rules for explaining them', async () => {
    const { registry, holders } = build();
    const result = await registry.dispatch(
      'getHolderActivity',
      { assetIdOrTicker: 'NVDA' },
      { userId: TESTER },
    );
    expect(holders.activity).toHaveBeenCalledWith({
      id: 'nvda',
      ticker: 'NVDA',
    });
    expect(result.modelOutput).toMatchObject({
      token: 'NVDAx',
      holder_count: 238_591,
      holder_growth_7d_pct: 1.5,
      holder_growth_30d_pct: null,
      data_quality: 'partial',
    });
    expect(JSON.stringify(result.modelOutput)).toMatch(
      /not owners of company shares/,
    );
    expect(JSON.stringify(result.modelOutput)).toMatch(
      /Never turn holder data alone/,
    );
  });
});

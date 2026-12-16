import { BadRequestException } from '@nestjs/common';
import type { StrategyDraftView } from '../../../../types/strategy-drafts';
import { resolveParams } from '../../../strategies/contract';
import { defaultLimits } from '../../../strategies/limits';
import { agentToolRegistryForTest } from '../agent-tool.registry.testing';

const OWNER = 'did:privy:owner';
const RUN = '11111111-1111-4111-8111-111111111111';
const VERSION = '22222222-2222-4222-8222-222222222222';
const caller = { userId: OWNER, walletAddress: 'wallet' };

const view = (over: Partial<StrategyDraftView> = {}): StrategyDraftView => ({
  id: '33333333-3333-4333-8333-333333333333',
  status: 'drafting',
  thesis: 'Hold QQQ above its 200-day average',
  assets: ['QQQ'],
  cadence: 'daily',
  revisesVersionId: null,
  reason: null,
  progress: null,
  versionId: null,
  authorModel: 'gpt-5.5',
  discarded: false,
  createdAt: '2026-12-09T00:00:00.000Z',
  updatedAt: '2026-12-09T00:00:00.000Z',
  result: null,
  ...over,
});

/** A finished three-month test that bought QQQ, then sold it. */
const historyTest = (id: string, params: Record<string, number>) => ({
  id,
  ownerId: OWNER,
  versionId: VERSION,
  assets: ['QQQ', 'XOM'],
  params,
  startingUsd: 1000,
  windowStart: '2026-09-14',
  windowEnd: '2026-12-10',
  status: 'done',
  summary: 'Bought QQQ in September and sold it in November.',
  error: null,
  createdAt: new Date('2026-12-10T12:00:00Z'),
  result: {
    sources: [
      {
        asset: 'QQQ',
        source: 'coingecko',
        coingeckoId: 'nasdaq-xstock',
        mint: null,
        sessionsBefore: 220,
      },
      {
        asset: 'XOM',
        source: 'tokens',
        coingeckoId: null,
        mint: 'xom-mint',
        sessionsBefore: 240,
      },
    ],
    indexSource: {
      asset: 'QQQ',
      source: 'coingecko',
      coingeckoId: 'nasdaq-xstock',
      mint: null,
      sessionsBefore: 220,
    },
    window: { from: '2026-09-14', to: '2026-12-10', sessions: 3 },
    startingUsd: 1000,
    endUsd: 1050,
    buyAndHoldEndUsd: 1080,
    costUsd: 1.5,
    fills: 2,
    skips: 0,
    stop: null,
    days: [
      {
        session: '2026-09-14',
        equityUsd: 1000,
        plays: [
          {
            kind: 'buy',
            asset: 'QQQ',
            usd: 1000,
            price: 500,
            costUsd: 0.75,
            explanation: 'Bought QQQ: it closed above its 200-day average.',
          },
        ],
      },
      { session: '2026-10-14', equityUsd: 1200, plays: [{ kind: 'hold' }] },
      {
        session: '2026-11-20',
        equityUsd: 1050,
        plays: [
          {
            kind: 'sell',
            asset: 'QQQ',
            usd: 1050,
            price: 525,
            costUsd: 0.75,
            explanation: 'Sold QQQ: it closed below its 200-day average.',
          },
        ],
      },
    ],
  },
});

function setup(
  env: Record<string, unknown> = {
    STRATEGY_PAPER_ENABLED: true,
    STRATEGY_USERS: [],
  },
) {
  const drafts = {
    create: jest.fn(() => Promise.resolve(view())),
    revise: jest.fn(() => Promise.resolve(view({ revisesVersionId: VERSION }))),
    list: jest.fn(() => Promise.resolve([view()])),
    assetUniverse: jest.fn(() => [
      {
        ticker: 'QQQ',
        name: 'Invesco QQQ',
        liquidityUsd: null,
        from: '1999-03-10',
        to: '2026-12-09',
        sessions: 6990,
      },
      {
        ticker: 'XOM',
        name: 'Exxon Mobil',
        liquidityUsd: 80_000.4,
        from: '1998-01-02',
        to: '2026-12-09',
        sessions: 7280,
      },
      {
        ticker: 'NVDA',
        name: 'NVIDIA',
        liquidityUsd: 2_500_000,
        from: '1999-01-22',
        to: '2026-12-09',
        sessions: 7020,
      },
      {
        ticker: 'NEWCO',
        name: 'NEWCO',
        liquidityUsd: null,
        from: '',
        to: '',
        sessions: 0,
      },
    ]),
  };
  const schema = {
    average_days: {
      type: 'integer' as const,
      label: 'Average length',
      min: 50,
      max: 250,
      default: 200,
    },
  };
  const versions = {
    listStrategies: jest.fn(() => Promise.resolve([])),
    card: jest.fn(() => Promise.resolve({ name: 'Market switch' })),
    getVersion: jest.fn(() =>
      Promise.resolve({ id: VERSION, paramsSchema: schema }),
    ),
    resolveParams: jest.fn(
      (
        v: { paramsSchema: typeof schema },
        given: Record<string, number>,
        assets: string[],
      ) => {
        try {
          return resolveParams(v.paramsSchema, given, assets);
        } catch (e) {
          throw new BadRequestException(String(e));
        }
      },
    ),
  };
  const run = {
    id: RUN,
    versionId: VERSION,
    mode: 'paper',
    status: 'running',
    holdReasons: [],
    assets: ['QQQ', 'XOM'],
    params: { average_days: 200 },
    limits: defaultLimits(['QQQ', 'XOM']),
    refs: { QQQ: { coingeckoId: 'nasdaq-xstock' }, XOM: { mint: 'xom-mint' } },
    lastDecisionAt: new Date(0),
    book: {
      cashUsdcRaw: '8999990000',
      positions: { XOM: { mint: 'xom-mint', quantityRaw: '1000000000' } },
      peakUsd: 10_050,
      previousCloseUsd: 10_000,
      markDay: '2026-12-15',
      lastMarkUsd: 10_040,
      lastMarkAt: '2026-12-15T21:00:00.000Z',
      costs: [],
      startingUsd: 10_000,
      lastDecisionInputs: {
        at: new Date(0).toISOString(),
        priceMode: 'stock',
        prices: [
          {
            asset: 'XOM',
            role: 'asset',
            source: 'stock_feed',
            lastSession: '2026-12-15',
            lastClose: 104,
          },
        ],
      },
    },
    nextAt: null,
  };
  const runs = {
    listRuns: jest.fn(() => Promise.resolve([])),
    getRun: jest.fn((_id: string, owner: string) =>
      owner === OWNER
        ? Promise.resolve(run)
        : Promise.reject(new Error('not yours')),
    ),
    events: jest.fn(() =>
      Promise.resolve([
        {
          at: new Date(0),
          type: 'skip',
          payload: {
            side: 'buy',
            asset: 'QQQ',
            usdcRaw: '500000000',
            rule: 'maxRoundTripBps',
          },
          explanation:
            'Skipped buying $500.00 of QQQ: the spread is above the cap.',
        },
        {
          at: new Date(0),
          type: 'decision',
          explanation: 'Held QQQ: it closed above its 200-day average.',
        },
      ]),
    ),
    // Bought 10 XOM for $1,000 (plus the $0.01 fee); the book still holds them.
    fills: jest.fn(() =>
      Promise.resolve({
        complete: true,
        fills: [
          {
            at: new Date('2026-12-10T21:00:00Z'),
            payload: {
              side: 'buy',
              asset: 'XOM',
              quantityRaw: '1000000000',
              usdcRaw: '1000000000',
            },
          },
        ],
      }),
    ),
  };
  const tests = {
    list: jest.fn(() =>
      Promise.resolve([
        historyTest('44444444-4444-4444-8444-444444444444', {
          average_days: 200,
        }),
        historyTest('55555555-5555-4555-8555-555555555555', {
          average_days: 100,
        }),
      ]),
    ),
  };
  // A skipped QQQ buy that kept rising: 20 sessions on, buying would have made $40.
  const whatIfs = {
    forRun: jest.fn(() =>
      Promise.resolve([
        {
          kind: 'skip',
          side: 'buy',
          asset: 'QQQ',
          usdcRaw: 500_000_000n,
          eventAt: new Date('2026-11-02T15:00:00Z'),
          status: 'open',
          baseSession: '2026-10-30',
          baseClose: 500,
          outcomes: [
            {
              sessions: 20,
              session: '2026-11-27',
              close: 540,
              effectUsd: -40,
              effectPct: -8,
            },
          ],
        },
      ]),
    ),
  };
  const registry = agentToolRegistryForTest({
    strategies: { env, drafts, versions, runs, tests, whatIfs },
  });
  return { registry, drafts, versions, runs, tests };
}

const STRATEGY_TOOLS = new Set([
  'draftStrategy',
  'reviseStrategy',
  'listMyStrategies',
  'listStrategyAssets',
  'getStrategyRun',
  'proposeRunChange',
]);
const names = (r: ReturnType<typeof setup>['registry'], c = caller) =>
  r
    .getSchemas(c)
    .map((s) => s.name)
    .filter((n) => STRATEGY_TOOLS.has(n));

describe('strategy chat tools', () => {
  it('are offered only to signed-in callers while strategies are on', () => {
    expect(names(setup().registry)).toEqual([
      'draftStrategy',
      'reviseStrategy',
      'listMyStrategies',
      'listStrategyAssets',
      'getStrategyRun',
      'proposeRunChange',
    ]);
    expect(
      names(setup().registry, { walletAddress: 'wallet' } as never),
    ).toEqual([]);
    expect(
      names(
        setup({ STRATEGY_PAPER_ENABLED: false, STRATEGY_USERS: [] }).registry,
      ),
    ).toEqual([]);
  });

  it('offers the tools only to listed users while strategies are off for everyone', () => {
    const { registry } = setup({
      STRATEGY_PAPER_ENABLED: false,
      STRATEGY_USERS: ['did:privy:owner'],
    });
    expect(names(registry, { userId: 'did:privy:owner' } as never)).toContain(
      'draftStrategy',
    );
    expect(names(registry, { userId: 'did:privy:other' } as never)).toEqual([]);
  });

  it('tells the agent to pick fitting assets from listStrategyAssets', () => {
    const { registry } = setup();
    const draft = registry
      .getSchemas(caller)
      .find((d) => d.name === 'draftStrategy');
    expect(draft?.description).toMatch(/Choose the assets yourself/);
    expect(draft?.description).toContain('call listStrategyAssets');
  });

  it('lists the testable assets most liquid first, with years of history', async () => {
    const { registry } = setup();
    const result = await registry.dispatch('listStrategyAssets', {}, caller);
    expect(result.output).toEqual({
      columns: ['ticker', 'name', 'years', 'liquidityUsd'],
      count: 4,
      rows: [
        ['NVDA', 'NVIDIA', 27.9, 2_500_000],
        ['XOM', 'Exxon Mobil', 28.9, 80_000],
        ['NEWCO', 'NEWCO', null, null],
        ['QQQ', 'Invesco QQQ', 27.8, null],
      ],
    });
  });

  it('filters the testable assets by ticker or name', async () => {
    const { registry } = setup();
    const byName = await registry.dispatch(
      'listStrategyAssets',
      { search: 'exxon' },
      caller,
    );
    expect(byName.output).toMatchObject({
      count: 1,
      rows: [['XOM', 'Exxon Mobil', 28.9, 80_000]],
    });
    const byTicker = await registry.dispatch(
      'listStrategyAssets',
      { search: 'qq' },
      caller,
    );
    expect(byTicker.output).toMatchObject({ count: 1 });
  });

  it('refuses dispatch for a caller without a session', async () => {
    const { registry, drafts } = setup();
    await expect(
      registry.dispatch(
        'draftStrategy',
        { thesis: 'x' },
        { walletAddress: 'w' },
      ),
    ).rejects.toThrow('Unknown agent tool');
    expect(drafts.create).not.toHaveBeenCalled();
  });

  it('drafts for the session owner and returns a draft card at once', async () => {
    const { registry, drafts } = setup();
    const result = await registry.dispatch(
      'draftStrategy',
      {
        thesis: 'Hold QQQ above its 200-day average',
        assets: ['qqq'],
        cadence: 'daily',
        userId: 'did:privy:attacker',
      },
      { ...caller, threadId: 'thread-1', chatModel: 'claude-opus' },
    );
    expect(drafts.create).toHaveBeenCalledWith({
      ownerId: OWNER,
      threadId: 'thread-1',
      thesis: 'Hold QQQ above its 200-day average',
      assets: ['qqq'],
      cadence: 'daily',
      model: 'claude-opus',
    });
    expect(result.artifact).toMatchObject({
      type: 'strategy_draft',
      data: { draftId: view().id, status: 'drafting' },
    });
    expect(JSON.stringify(result.modelOutput)).toMatch(
      /Never say or imply the strategy will make money/,
    );
    // Reopening the thread rebuilds the card from the stored output.
    expect(registry.artifactFromOutput('draftStrategy', result.output)).toEqual(
      result.artifact,
    );
    expect(
      registry.artifactFromOutput('draftStrategy', 'plain text'),
    ).toBeUndefined();
  });

  it('revises only a well-formed version id, for the owner', async () => {
    const { registry, drafts } = setup();
    await expect(
      registry.dispatch(
        'reviseStrategy',
        { versionId: 'v1', change: 'weekly' },
        caller,
      ),
    ).rejects.toThrow('versionId');
    const result = await registry.dispatch(
      'reviseStrategy',
      { versionId: VERSION, change: 'check weekly instead of monthly' },
      caller,
    );
    expect(drafts.revise).toHaveBeenCalledWith(
      expect.objectContaining({ ownerId: OWNER, versionId: VERSION }),
    );
    expect(result.artifact?.type).toBe('strategy_draft');
  });

  // Fails if the agent loses sight of the user's Try on history tests, the
  // bug where a tagged agent said it could not see a three-month test.
  it('reads a run with its recorded explanations and its playbook tests', async () => {
    const { registry, runs, tests } = setup();
    const result = await registry.dispatch(
      'getStrategyRun',
      { runId: RUN },
      caller,
    );
    expect(runs.getRun).toHaveBeenCalledWith(RUN, OWNER);
    expect(tests.list).toHaveBeenCalledWith(OWNER, VERSION, 5);
    expect(result.output).toMatchObject({
      name: 'Market switch',
      lastDecisionInputs: {
        prices: [{ asset: 'XOM', source: 'stock_feed', lastClose: 104 }],
      },
      paperBook: { startingUsd: 10_000, valueUsd: 10_040, resultUsd: 40 },
      holdings: [
        {
          asset: 'XOM',
          shares: 10,
          costUsd: 1000.01,
          valueUsd: 1040,
          valuedAtSession: '2026-12-15',
          resultUsd: 39.99,
        },
      ],
      trades: [{ side: 'buy', asset: 'XOM', usd: 1000 }],
      whatIfs: {
        measuredAtSessions: 20,
        summary: [
          { kind: 'skip', side: 'buy', measured: 1, hurt: 1, effectUsd: -40 },
        ],
        recent: [
          {
            kind: 'skip',
            asset: 'QQQ',
            usd: 500,
            waiting: true,
            baseClose: 500,
            after: [{ sessions: 20, effectUsd: -40 }],
          },
        ],
      },
      events: [
        {
          type: 'skip',
          asset: 'QQQ',
          usd: 500,
          rule: 'maxRoundTripBps',
        },
        { explanation: 'Held QQQ: it closed above its 200-day average.' },
      ],
      historyTests: [
        {
          kind: 'history_test',
          sources: [
            { asset: 'QQQ', source: 'coingecko', coingeckoId: 'nasdaq-xstock' },
            { asset: 'XOM', source: 'tokens', coingeckoId: null },
          ],
          indexSource: { asset: 'QQQ', source: 'coingecko' },
          from: '2026-09-14',
          to: '2026-12-10',
          endUsd: 1050,
          buyAndHoldEndUsd: 1080,
          sameSetupAsAgent: true,
          samePricesAsAgent: true,
          // From the 1,200 high to 1,050.
          worstFallPct: 12.5,
          trades: [
            {
              session: '2026-09-14',
              kind: 'buy',
              explanation: 'Bought QQQ: it closed above its 200-day average.',
            },
            {
              session: '2026-11-20',
              kind: 'sell',
              explanation: 'Sold QQQ: it closed below its 200-day average.',
            },
          ],
          moreTrades: 0,
        },
        { sameSetupAsAgent: false },
      ],
    });
    expect(result.artifact).toBeUndefined();
  });

  it('distinguishes two tokens for the same ticker even when the rules match and drops stale inputs', async () => {
    const { registry, runs } = setup();
    const agent = await runs.getRun(RUN, OWNER);
    runs.getRun.mockResolvedValueOnce({
      ...agent,
      lastDecisionAt: new Date(1000),
      refs: { ...agent.refs, QQQ: { coingeckoId: 'another-qqq-token' } },
    });
    const result = await registry.dispatch(
      'getStrategyRun',
      { runId: RUN },
      caller,
    );
    expect(result.output).toMatchObject({
      lastDecisionInputs: null,
      historyTests: [
        { sameSetupAsAgent: true, samePricesAsAgent: false },
        { sameSetupAsAgent: false, samePricesAsAgent: false },
      ],
    });
  });

  it('marks only the read-only tools safe for the terminal', () => {
    const { registry } = setup();
    expect(
      [
        'draftStrategy',
        'reviseStrategy',
        'listMyStrategies',
        'listStrategyAssets',
        'getStrategyRun',
        'proposeRunChange',
      ].filter((n) => registry.terminalSafe(n)),
    ).toEqual(['listMyStrategies', 'listStrategyAssets', 'getStrategyRun']);
  });

  describe('proposeRunChange', () => {
    it('proposes params within bounds and changes nothing', async () => {
      const { registry, runs } = setup();
      const result = await registry.dispatch(
        'proposeRunChange',
        {
          runId: RUN,
          params: [{ name: 'average_days', value: 150 }],
          limits: null,
          reason: 'Reacts sooner.',
        },
        caller,
      );
      expect(result.artifact).toEqual({
        type: 'strategy_run_proposal',
        data: {
          runId: RUN,
          name: 'Market switch',
          params: [
            {
              name: 'average_days',
              label: 'Average length',
              from: 200,
              to: 150,
            },
          ],
          nextParams: { average_days: 150 },
          limits: null,
          nextLimits: null,
          reason: 'Reacts sooner.',
        },
      });
      expect(Object.keys(runs)).not.toContain('setParams');
    });

    it('refuses params outside the bounds', async () => {
      const { registry } = setup();
      await expect(
        registry.dispatch(
          'proposeRunChange',
          {
            runId: RUN,
            params: [{ name: 'average_days', value: 5 }],
            limits: null,
            reason: 'x',
          },
          caller,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('proposes limits as full documents the existing route accepts', async () => {
      const { registry } = setup();
      const result = await registry.dispatch(
        'proposeRunChange',
        {
          runId: RUN,
          params: null,
          limits: { maxDrawdownPct: 15 },
          reason: 'Stop earlier.',
        },
        caller,
      );
      const data = result.output as {
        nextLimits: { maxDrawdownPct: number };
        limits: { from: string[]; to: string[] };
      };
      expect(data.nextLimits.maxDrawdownPct).toBe(15);
      expect(data.limits.to.join('\n')).toContain('15%');
      await expect(
        registry.dispatch(
          'proposeRunChange',
          {
            runId: RUN,
            params: null,
            limits: { maxDrawdownPct: 95 },
            reason: 'x',
          },
          caller,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('refuses a proposal that changes nothing', async () => {
      const { registry } = setup();
      await expect(
        registry.dispatch(
          'proposeRunChange',
          {
            runId: RUN,
            params: [{ name: 'average_days', value: 200 }],
            limits: null,
            reason: 'x',
          },
          caller,
        ),
      ).rejects.toThrow('Nothing would change');
    });
  });
});

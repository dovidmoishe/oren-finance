import type { StrategyTestResult } from '../../types/strategies';
import type { ChatModel, ModelRequest } from '../agent-loop/types';
import {
  numbersIn,
  summarizeTest,
  templateSummary,
  testFacts,
  unsupportedNumbers,
} from './strategy-test-summary';

const check = (pass: boolean) => ({
  id: 'index_above_average',
  label: 'QQQ above its 200-day average',
  value: pass ? 690.12 : 640.5,
  threshold: 682.56,
  pass,
});

const result: StrategyTestResult = {
  window: { from: '2026-11-24', to: '2026-12-08', sessions: 10 },
  startingUsd: 10_000,
  assets: ['QQQ'],
  params: { average_days: 200, check: 'monthly' },
  limits: {
    version: 1,
    allowedAssets: ['QQQ'],
    maxPositionPct: 100,
    maxOrderUsd: 10_000,
    maxDrawdownPct: 25,
    maxDailyLossPct: null,
    maxCostPctPerYear: 1,
    maxRoundTripBps: 100,
  },
  roundTripBps: { QQQ: 75 },
  feeUsd: 0.01,
  sources: [
    {
      asset: 'QQQ',
      source: 'coingecko',
      coingeckoId: 'nasdaq-xstock',
      mint: null,
      sessionsBefore: 300,
    },
  ],
  indexSource: {
    asset: 'QQQ',
    source: 'coingecko',
    coingeckoId: 'nasdaq-xstock',
    mint: null,
    sessionsBefore: 300,
  },
  days: [
    {
      session: '2026-11-24',
      at: '2026-11-24T21:00:00.000Z',
      closes: { QQQ: 690.12 },
      targets: { QQQ: 1 },
      checks: [check(true)],
      plays: [
        {
          kind: 'buy',
          asset: 'QQQ',
          usd: 9999.99,
          shares: 14.43,
          price: 690.12,
          costUsd: 38.48,
          reason: null,
          explanation:
            'Bought 14.43 QQQ for $10,000. The strategy targets QQQ at 100%: QQQ above its 200-day average (690.12 vs 682.56).',
        },
      ],
      equityUsd: 9923.4,
      cashUsd: 0,
      buyAndHoldUsd: 9923.4,
    },
    {
      session: '2026-12-08',
      at: '2026-12-08T21:00:00.000Z',
      closes: { QQQ: 640.5 },
      targets: {},
      checks: [check(false)],
      plays: [
        {
          kind: 'sell',
          asset: 'QQQ',
          usd: 9201.17,
          shares: 14.43,
          price: 640.5,
          costUsd: 35.12,
          reason: null,
          explanation: 'Sold 14.43 QQQ for $9,201.17.',
        },
      ],
      equityUsd: 9201.17,
      cashUsd: 9201.17,
      buyAndHoldUsd: 9210.66,
    },
  ],
  endUsd: 9201.17,
  buyAndHoldEndUsd: 9210.66,
  costUsd: 73.6,
  fills: 2,
  skips: 0,
  stop: null,
  endWeights: {},
  warnings: [],
};

const facts = testFacts(result, {
  name: 'Market switch',
  summary: 'Hold QQQ above its 200-day average.',
});

function model(replies: (string | Error)[]) {
  const requests: ModelRequest[] = [];
  const m: ChatModel = {
    id: 'cencori/gpt-5-mini',
    model: 'gpt-5-mini',
    parallelToolCalls: true,
    turn: (request) => {
      requests.push(structuredClone({ ...request, signal: undefined }));
      const next = replies.shift();
      if (next instanceof Error) return Promise.reject(next);
      return Promise.resolve({
        message: { role: 'assistant', content: next ?? '' },
        finishReason: 'stop',
        usage: {
          inputTokens: 900,
          outputTokens: 200,
          cachedInputTokens: 0,
          reasoningTokens: 0,
          costUsd: 0.0006,
        },
        servedModel: 'gpt-5-mini',
        requestId: null,
        retries: 0,
        ms: 10,
      });
    },
  };
  return { m, requests };
}

describe('test summary facts and number guard', () => {
  it('builds facts from the recorded numbers only', () => {
    expect(facts).toMatchObject({
      test: {
        sessions: 10,
        weeks: 2,
        from: 'Nov 24',
        to: 'Dec 8',
        prices: 'CoinGecko',
      },
      startingUsd: 10_000,
      endUsd: 9201.17,
      changePct: -7.99,
      buyAndHold: { endUsd: 9210.66, changePct: -7.89 },
      differenceUsd: -9.49,
      fills: 2,
      costUsd: 73.6,
      roundTripPct: 0.75,
    });
    expect(facts.held).toBe('all cash');
    expect(facts.stoppedAtLimit).toBeNull();
    expect(facts.lastDecision).toEqual({
      aimedFor: 'all cash',
      checks: ['QQQ above its 200-day average (640.5 vs 682.56): not met'],
      wouldChange: ['It buys back once QQQ above its 200-day average is met.'],
    });
  });

  it('reads numbers the way they are written', () => {
    expect(
      numbersIn('From $10,000 to $9,201.17, down 7.99%, in 10 sessions.'),
    ).toEqual([
      { raw: '10000', value: 10000 },
      { raw: '9201.17', value: 9201.17 },
      { raw: '7.99', value: 7.99 },
      { raw: '10', value: 10 },
    ]);
  });

  it('accepts numbers from the facts, rounded, and rejects invented ones', () => {
    expect(
      unsupportedNumbers(
        'Over two weeks (Nov 24 to Dec 8) it ended at $9,201.17, 7.99% lower, against $9,210.66 for holding; QQQ closed at 640.5 under its 200-day average of 682.56.',
        facts,
      ),
    ).toEqual([]);
    expect(
      unsupportedNumbers('It would have made 12% next month at $9,500.', facts),
    ).toEqual(['12', '9500']);
  });

  it('writes a template that passes its own guard', () => {
    const text = templateSummary(facts);
    expect(text).toContain('not a prediction');
    expect(text).toContain('$9,211');
    expect(text).toContain(
      'It buys back once QQQ above its 200-day average is met.',
    );
    expect(unsupportedNumbers(text, facts)).toEqual([]);
  });

  it('says what it held, not the targets, when a final buy did not fill', () => {
    const last = result.days[result.days.length - 1];
    const skipped: StrategyTestResult = {
      ...result,
      days: [
        ...result.days.slice(0, -1),
        { ...last, targets: { QQQ: 1 }, checks: [check(true)] },
      ],
      endWeights: {},
    };
    const f = testFacts(skipped, { name: 'Switch', summary: '' });
    expect(f.held).toBe('all cash');
    expect(f.lastDecision?.aimedFor).toBe('QQQ 100%');
    expect(templateSummary(f)).toContain(
      'held all cash; the rules aimed for QQQ 100%',
    );
  });

  it('says when a loss limit stopped the test', () => {
    const f = testFacts(
      {
        ...result,
        stop: {
          session: '2026-12-01',
          cause: 'down 25.3% from its peak of $10,000, at your 25% limit',
        },
      },
      { name: 'Switch', summary: '' },
    );
    expect(templateSummary(f)).toContain(
      'It stopped at a loss limit on Dec 1: down 25.3% from its peak',
    );
    expect(unsupportedNumbers(templateSummary(f), f)).toEqual([]);
  });
});

describe('summarizeTest', () => {
  const good =
    'This is a test on two weeks of past data, not a prediction. The rules bought QQQ while it was above its 200-day average and sold on Dec 8 when it closed at 640.5, under 682.56. Holding would have ended at $9,210.66 against $9,201.17.';

  it('uses the template without a model', async () => {
    const out = await summarizeTest(facts, null);
    expect(out).toMatchObject({
      model: 'template',
      fallback: 'no model gateway is configured',
    });
    expect(out.text).toBe(templateSummary(facts));
  });

  it('keeps a summary whose numbers all come from the facts', async () => {
    const { m, requests } = model([good]);
    const out = await summarizeTest(facts, m, { maxCostUsd: 0.01 });
    expect(out).toEqual({
      text: good,
      model: 'cencori/gpt-5-mini',
      costUsd: 0.0006,
      fallback: null,
    });
    expect(requests[0]).toMatchObject({ tools: [], maxCostUsd: 0.01 });
    expect(
      JSON.parse((requests[0].messages[0] as { content: string }).content),
    ).toMatchObject({ endUsd: facts.endUsd, lastDecision: facts.lastDecision });
    expect(requests[0].system).toMatch(/not a prediction|only numbers/);
  });

  it('keeps private metadata, settings and the daily ledger out of provider requests', async () => {
    const { m, requests } = model(['Invented 987654321', good]);
    const marker = 'private-marker';
    await summarizeTest(
      {
        ...facts,
        strategy: { name: marker, summary: marker },
        settings: { owner: marker },
        days: [{ date: marker, equityUsd: 42, plays: [marker] }],
      },
      m,
    );
    expect(requests).toHaveLength(2);
    for (const request of requests)
      expect(JSON.stringify(request)).not.toContain(marker);
  });

  it('aborts stalled inference and returns recorded facts even if the provider ignores cancellation', async () => {
    jest.useFakeTimers();
    try {
      const { m } = model([]);
      let signal: AbortSignal | undefined;
      m.turn = (request) => {
        signal = request.signal;
        return new Promise(() => {});
      };
      const pending = summarizeTest(facts, m);
      await jest.advanceTimersByTimeAsync(20001);
      expect((await pending).text).toBe(templateSummary(facts));
      expect(signal?.aborted).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  it('retries once with the invented numbers named', async () => {
    const { m, requests } = model([
      'It would have earned 14% next month.',
      good,
    ]);
    const out = await summarizeTest(facts, m);
    expect(out.text).toBe(good);
    expect(out.costUsd).toBeCloseTo(0.0012);
    expect(requests).toHaveLength(2);
    const retry = requests[1].messages.at(-1);
    expect(retry?.role).toBe('user');
    expect(retry?.content).toContain('These numbers are not in the facts: 14.');
  });

  it('falls back to the template after two failed answers', async () => {
    const { m } = model(['Up 14%.', 'Up 15%.']);
    const out = await summarizeTest(facts, m);
    expect(out.model).toBe('template');
    expect(out.fallback).toMatch(/numbers not in the facts: 15/);
    expect(out.text).toBe(templateSummary(facts));
  });

  it('falls back to the template when the call fails', async () => {
    const { m } = model([new TypeError('network')]);
    const out = await summarizeTest(facts, m);
    expect(out).toMatchObject({
      model: 'template',
      fallback: 'the model call failed (TypeError)',
    });
  });
});

import { sessionCandles } from '../paper/backtest';
import {
  draftStrategy,
  parseReply,
  type ModelMessage,
  type StrategyModel,
} from './author';
import type {
  AgentResult,
  ChatModel,
  ToolCall,
  TurnRecord,
} from '../agent-loop/types';
import { runStrategyAgent } from './author-agent';
import { MARKET_SWITCH } from './builtin';
import type { StrategyData } from './engine';
import { runGates, type GateOptions } from './gates';
import {
  claimSetting,
  newSweepShare,
  sweepSettings,
  type SweepHelpers,
} from './sweep';
import { addHold, explainHolds, liftHold, runStatus } from './holds';
import { explainDecision, formatReport } from './report';
import { StrategySandbox } from './sandbox';

const DAY = 24 * 60 * 60 * 1000;

/** Weekday daily bars from 2012 on a wavy, drifting path. */
function bars(days: number, phase: number, startAt = '2012-01-02') {
  const out: Parameters<typeof sessionCandles>[0] = [];
  for (let d = 0, t = Date.parse(startAt); d < days; d++, t += DAY) {
    const wd = new Date(t).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    const close =
      100 + 15 * Math.sin((out.length + phase) / 45) + out.length * 0.02;
    out.push({
      date: new Date(t).toISOString(),
      open: close,
      high: close,
      low: close,
      close,
    });
  }
  return out;
}

function data(): StrategyData {
  const qqq = {
    asset: 'QQQ',
    ticker: 'QQQ',
    roundTripBps: 10,
    // 2012 is warm-up for the longest allowed average (250 days); 2013 is the window.
    ...sessionCandles(bars(740, 0)),
  };
  // A younger listing: its history starts a year later.
  const young = {
    asset: 'NEWCO',
    ticker: 'NEWCO',
    roundTripBps: 10,
    ...sessionCandles(bars(375, 20, '2013-01-02')),
  };
  return { assets: [qqq, young], index: qqq.daily };
}

/** Just over the backtest gate's 250 daily decisions, to keep every gate run short. */
const window: Omit<GateOptions, 'variantsTried'> = {
  from: Date.parse('2013-01-01'),
  to: Date.parse('2014-01-06'),
  periods: [
    { label: 'H1 2013', from: '2013-01-01', to: '2013-07-01' },
    { label: 'H2 2013', from: '2013-07-01', to: '2014-01-01' },
  ],
  stressYears: [2013],
};
/**
 * A short sweep window for tests about sweep failures and scheduling rather
 * than the sweep's results: each setting replays only these last weeks.
 */
const shortSweep = {
  from: Date.parse('2013-11-01'),
  to: window.to,
};

const strategy = (params: string, body: string) => `
const params = ${params};
function evaluate(ctx, p, state) {
  ${body}
}`;

describe('strategy gates', () => {
  let sandbox: StrategySandbox;
  const d = data();
  beforeAll(async () => {
    sandbox = await StrategySandbox.create();
  });
  afterAll(() => sandbox.dispose());

  it('passes the built-in market switch through every gate and reports it next to buy-and-hold', async () => {
    const r = await runGates(sandbox, MARKET_SWITCH, d, {
      ...window,
      variantsTried: 1,
    });
    expect(r.gates.map((g) => [g.id, g.pass])).toEqual([
      ['loads', true],
      ['replay', true],
      ['sweep', true],
      ['backtest', true],
    ]);
    expect(r.passed).toBe(true);
    expect(r.replay?.mismatches).toBe(0);
    // A monthly switch on QQQ barely spends anything on trading.
    expect(r.costPctPerYear!).toBeLessThan(0.5);
    expect(r.sweep.every((s) => s.costPctPerYear < 3)).toBe(true);
    expect(formatReport(r)).toMatch(/Trading costs: .*budget 3% a year/);
    // A daily decision for each session of the year-long window.
    expect(r.replay!.decisions).toBeGreaterThanOrEqual(250);
    // Settings that resolve to the defaults run once.
    expect(new Set(r.sweep.map((s) => JSON.stringify(s.params))).size).toBe(
      r.sweep.length,
    );
    expect(r.sweep.map((s) => s.label)).toEqual(
      expect.arrayContaining([
        'the defaults',
        'average_days at its minimum',
        'check = daily',
        'asset = NEWCO',
      ]),
    );
    expect(r.periods.map((p) => p.label)).toEqual([
      'Full',
      'H1 2013',
      'H2 2013',
    ]);
    expect(r.periods[0].buyAndHold).not.toBeNull();
    expect(r.latest?.checks[0].id).toBe('index_above_average');
    expect(formatReport(r)).toMatch(/^PASSED/);
  });

  it('refuses a holder rule before approval when no point-in-time history exists', async () => {
    const source = MARKET_SWITCH.replace(
      'ctx.breadthPct',
      'ctx.holders.QQQ.count.at(-1)',
    );
    const report = await runGates(sandbox, source, d, {
      ...window,
      variantsTried: 1,
    });
    expect(report.passed).toBe(false);
    expect(report.gates.find((g) => g.id === 'backtest')?.summary).toContain(
      '90 days',
    );
  });

  it('stops at the first gate when the source does not load', async () => {
    const r = await runGates(sandbox, 'function evaluate() {}', d, {
      ...window,
      variantsTried: 2,
    });
    expect(r.passed).toBe(false);
    expect(r.gates[0]).toMatchObject({ id: 'loads', pass: false });
    expect(
      r.gates.slice(1).every((g) => !g.pass && g.summary.startsWith('Not run')),
    ).toBe(true);
  });

  it('stops the whole gate run once its total time budget is spent', async () => {
    const r = await runGates(sandbox, MARKET_SWITCH, d, {
      ...window,
      variantsTried: 1,
      maxMs: -1,
    });
    expect(r.passed).toBe(false);
    expect(r.gates[0]).toMatchObject({ id: 'loads', pass: true });
    expect(formatReport(r)).toMatch(/ran out of time/);
  });

  it('takes the sweep settings helpers leave and marks the ones a dead helper dropped', async () => {
    const claimed: number[] = [];
    const helpers: SweepHelpers = {
      help: (_source, share) => {
        // This helper claims the first setting before the gate thread starts, then dies.
        const i = claimSetting(share);
        if (i !== null) claimed.push(i);
        return Promise.reject(new Error('helper died'));
      },
    };
    const r = await runGates(
      sandbox,
      MARKET_SWITCH,
      d,
      {
        ...window,
        variantsTried: 1,
        // Not the reporting window, so no setting reuses the defaults run.
        sweep: shortSweep,
      },
      helpers,
    );
    expect(claimed).toEqual([0]);
    expect(r.sweep[0].error).toMatch(/stopped before it finished/);
    expect(r.sweep.slice(1).every((s) => s.error === null)).toBe(true);
    expect(r.gates.find((g) => g.id === 'sweep')?.pass).toBe(false);
    expect(r.warnings.join(' ')).toMatch(/helper died/);
  });

  it('stops helpers when the default setting fails', async () => {
    let cancelled = false;
    const helpers: SweepHelpers = {
      help: (_source, share) =>
        new Promise((resolve) => {
          const slots = new Int32Array(share.shared);
          const poll = () =>
            Atomics.load(slots, 1)
              ? ((cancelled = true), resolve(new Map()))
              : setTimeout(poll, 1);
          poll();
        }),
    };
    const r = await runGates(
      sandbox,
      'const params = {}; function evaluate() { throw new Error("boom"); }',
      d,
      { ...window, variantsTried: 1 },
      helpers,
    );
    expect(r.passed).toBe(false);
    expect(cancelled).toBe(true);
    expect(claimSetting({ ...newSweepShare([], window, 0) })).toBeNull();
  });

  it('fails the sweep when an allowed setting throws or churns', async () => {
    const edge = strategy(
      '{ n: { type: "integer", label: "Days", min: 10, max: 60, default: 20 } }',
      `if (p.n > 50) throw new Error("boom");
       const c = ctx.closes.QQQ, avg = priorAverage(c, p.n), last = c[c.length - 1];
       return { targets: avg !== null && last >= avg ? { QQQ: 1 } : {},
         checks: [{ id: "above", label: "QQQ above its average", value: last ?? null, threshold: avg, pass: avg !== null && last >= avg }], state: null };`,
    );
    const r = await runGates(sandbox, edge, d, {
      ...window,
      variantsTried: 1,
      sweep: shortSweep,
    });
    const sweep = r.gates.find((g) => g.id === 'sweep')!;
    expect(sweep.pass).toBe(false);
    expect(sweep.summary).toMatch(/n at its maximum: .*boom/);
    expect(r.gates.find((g) => g.id === 'replay')!.pass).toBe(true);

    const churn = strategy(
      '{}',
      `const on = Math.floor(ctx.at / 86400000) % 2 === 0;
       return { targets: on ? { QQQ: 1 } : {}, checks: [{ id: "even_day", label: "Even session", value: null, threshold: null, pass: on }], state: null };`,
    );
    const c = await runGates(sandbox, churn, d, {
      ...window,
      variantsTried: 6,
    });
    expect(c.gates.find((g) => g.id === 'sweep')!.summary).toMatch(
      /spend more on trading than the budget.*over the 3% budget/,
    );
    // Flipping all in and out every session costs about one round trip every two days.
    expect(c.costPctPerYear!).toBeGreaterThan(5);
    expect(c.turnoverPerYear!).toBeGreaterThan(100);
    expect(c.warnings.join(' ')).toMatch(/Trading costs take about/);
    // The same trading passes when the user's budget allows it: no count caps it.
    const allowed = await runGates(sandbox, churn, d, {
      ...window,
      variantsTried: 1,
      maxCostPctPerYear: 100,
    });
    expect(allowed.passed).toBe(true);
    expect(c.warnings.join(' ')).toMatch(/draft 6/);
  });

  it('sweeps the edges and middle of each param once', () => {
    const settings = sweepSettings(
      {
        n: {
          type: 'integer',
          label: 'n',
          min: 20,
          max: 250,
          default: 200,
          step: 10,
        },
        x: { type: 'number', label: 'x', min: 0, max: 1, default: 0 },
        mode: { type: 'enum', label: 'm', options: ['a', 'b'], default: 'a' },
      },
      ['QQQ'],
    );
    expect(settings.map((s) => s.params)).toEqual([
      {},
      { n: 20 },
      { n: 140 },
      { n: 250 },
      { x: 0.5 },
      { x: 1 },
      { mode: 'b' },
      // Every number at its minimum is { n: 20 } again (x defaults to 0), so it is dropped.
      { n: 250, x: 1 },
    ]);
  });
});

describe('run holds', () => {
  const at = new Date('2026-12-02T14:02:00Z');
  it('derives status from holds and lifts each kind only its own way', () => {
    let holds = addHold(
      [],
      'limit',
      'down 21% from its peak, over the 20% limit',
      at,
    ).holds;
    holds = addHold(holds, 'user', 'paused by you', at).holds;
    expect(runStatus(holds)).toBe('held');
    expect(() => liftHold(holds, 'limit', 'user')).toThrow(
      /new limits the user approves, not the user/,
    );
    holds = liftHold(holds, 'user', 'user').holds;
    expect(runStatus(holds)).toBe('held');
    expect(explainHolds(holds)).toEqual([
      'Stopped at a limit: down 21% from its peak, over the 20% limit',
    ]);
    expect(() => liftHold(holds, 'kill', 'user')).toThrow(/lifted by Oren/);
    holds = liftHold(holds, 'limit', 'new_limits').holds;
    expect(runStatus(holds)).toBe('running');
    expect(runStatus([], new Date())).toBe('ended');
  });

  it('keeps the first cause when a kind is held twice', () => {
    const first = addHold([], 'feed', 'price feed stale since 14:02', at);
    const again = addHold(first.holds, 'feed', 'still stale', at);
    expect(again.changed).toBe(false);
    expect(again.holds[0].cause).toBe('price feed stale since 14:02');
  });
});

describe('explanations', () => {
  it('explains a decision from its recorded checks only', () => {
    expect(
      explainDecision({
        targets: {},
        checks: [
          {
            id: 'index_above_average',
            label: 'QQQ above its 200-day average',
            value: 650.99,
            threshold: 682.56,
            pass: false,
          },
        ],
      }),
    ).toBe(
      'Hold cash. Not met: QQQ above its 200-day average (650.99 vs 682.56).',
    );
    expect(
      explainDecision({
        targets: { QQQ: 0.6 },
        checks: [
          {
            id: 'ok',
            label: 'Breadth at least 50%',
            value: 55.5,
            threshold: 50,
            pass: true,
          },
        ],
      }),
    ).toBe(
      'Hold QQQ 60%, rest in cash. Met: Breadth at least 50% (55.5 vs 50).',
    );
  });
});

describe('strategy author', () => {
  let sandbox: StrategySandbox;
  const d = data();
  const gates = (source: string, variantsTried: number) =>
    runGates(sandbox, source, d, {
      ...window,
      variantsTried,
      sweep: shortSweep,
    });
  beforeAll(async () => {
    sandbox = await StrategySandbox.create();
  });
  afterAll(() => sandbox.dispose());

  const scripted = (replies: string[]) => {
    const seen: ModelMessage[][] = [];
    const model: StrategyModel = {
      id: 'test/scripted',
      complete: (messages) => {
        seen.push(messages.map((m) => ({ ...m })));
        return Promise.resolve({
          text: replies[seen.length - 1],
          outputTokens: 10,
        });
      },
    };
    return { model, seen };
  };
  const fence = '```';
  const good = `NAME: Trend hold
SUMMARY: Holds QQQ while it closes above its average and sits in cash otherwise. It lags at turns.
${fence}js
const params = { days: { type: "integer", label: "Average length in trading days", min: 20, max: 100, default: 50, step: 10 } };
function evaluate(ctx, p, state) {
  const c = ctx.closes.QQQ, avg = priorAverage(c, p.days), last = c.length ? c[c.length - 1] : null;
  const on = avg !== null && last >= avg;
  return { targets: on ? { QQQ: 1 } : {}, checks: [{ id: "above", label: "QQQ above its " + p.days + "-day average", value: last, threshold: avg, pass: on }], state: null };
}
${fence}`;

  it('feeds each failure back until the strategy passes, then builds the card', async () => {
    const { model, seen } = scripted([
      'Here is my idea: buy when it goes up.',
      good.replace('const on =', 'const now = Date.now(); const on ='),
      good,
    ]);
    const r = await draftStrategy(model, sandbox, gates, {
      thesis: 'Hold QQQ in uptrends',
      assets: ['QQQ', 'NEWCO'],
    });
    expect(r.ok).toBe(true);
    expect(r.attempts.map((a) => a.failure?.stage ?? 'passed')).toEqual([
      'reply',
      'gates',
      'passed',
    ]);
    expect(seen[1].at(-1)!.content).toMatch(/no ```js code block/);
    expect(seen[2].at(-1)!.content).toMatch(/Date.now is not available/);
    expect(r.report!.variantsTried).toBe(3);
    expect(r.card).toMatchObject({
      name: 'Trend hold',
      gatesPassed: true,
      params: [
        { name: 'days', value: 50, allowed: '20 to 100 in steps of 10' },
      ],
      checks: ['QQQ above its 50-day average'],
    });
  });

  it('records a refusal when the thesis needs data strategies cannot see', async () => {
    const { model } = scripted([
      'CANNOT: earnings dates are not in the data a strategy can read.',
    ]);
    const r = await draftStrategy(model, sandbox, gates, {
      thesis: 'Buy before earnings',
      assets: ['QQQ'],
    });
    expect(r).toMatchObject({
      ok: false,
      refusal: 'earnings dates are not in the data a strategy can read.',
    });
    expect(r.attempts).toHaveLength(1);
  });

  const toolModel = (calls: ToolCall[][]) => {
    let i = 0;
    const model: ChatModel = {
      id: 'test/tools',
      model: 'tools',
      parallelToolCalls: true,
      turn: () => {
        const toolCalls = calls[i++];
        return Promise.resolve({
          message: { role: 'assistant', content: '', toolCalls },
          finishReason: 'tool_calls',
          usage: {
            inputTokens: 1,
            outputTokens: 1,
            cachedInputTokens: 0,
            reasoningTokens: 0,
            costUsd: 0,
          },
          servedModel: 'tools',
          requestId: null,
          retries: 0,
          ms: 0,
        });
      },
    };
    return model;
  };
  const tc = (id: string, name: string, input: unknown): ToolCall => ({
    id,
    name,
    arguments: JSON.stringify(input),
  });

  it('writes, tests and submits on the agent loop, refusing code that fails', async () => {
    const source = good.split(`${fence}js\n`)[1].split(fence)[0];
    const bad = source.replace(
      'const on =',
      'const now = Date.now(); const on =',
    );
    const draft = {
      name: 'Trend hold',
      summary: 'Holds QQQ above its average, cash otherwise. It lags at turns.',
    };
    const events: string[] = [];
    const r = await runStrategyAgent(
      toolModel([
        [tc('1', 'test_strategy', { ...draft, source: bad })],
        [tc('2', 'submit_strategy', { ...draft, source: bad, changes: [] })],
        [
          tc('3', 'submit_strategy', {
            ...draft,
            source,
            changes: [
              'You asked for uptrends; it reads an uptrend as a close above the 50-day average.',
            ],
          }),
        ],
      ]),
      sandbox,
      gates,
      {
        thesis: 'Hold QQQ in uptrends',
        assets: ['qqq', 'NEWCO'],
        onEvent: (e) =>
          e.type === 'tool_end' &&
          events.push(`${e.call.name}:${e.isError ? 'error' : 'ok'}`),
      },
    );
    expect(events).toEqual([
      'test_strategy:error',
      'submit_strategy:error',
      'submit_strategy:ok',
    ]);
    expect(r).toMatchObject({ ok: true, stopReason: 'output' });
    expect(r.output).toMatchObject({
      kind: 'strategy',
      name: 'Trend hold',
      card: {
        gatesPassed: true,
        changesFromThesis: [
          'You asked for uptrends; it reads an uptrend as a close above the 50-day average.',
        ],
      },
    });
    // The failed draft counts: this one is the second variant tried.
    expect(
      r.output!.kind === 'strategy' && r.output!.report.variantsTried,
    ).toBe(2);
    expect(r.messages[4].role).toBe('tool');
    expect(r.messages[4].content).toMatch(/Refused, it failed the gates/);
  });

  it('declines on the agent loop, and hands a transcript sink the run in full', async () => {
    // Catches redacting every sink: a benchmark transcript (`--out`) keeps
    // tool inputs and the result. Only a private draft's history is blanked,
    // where that sink is built (`strategy-drafts.worker.spec.ts`).
    const turns: TurnRecord[] = [];
    const results: AgentResult[] = [];
    const reason = 'Earnings dates are not in the data.';
    const r = await runStrategyAgent(
      toolModel([[tc('1', 'decline_thesis', { reason })]]),
      sandbox,
      gates,
      {
        thesis: 'Buy before earnings',
        assets: ['QQQ'],
        sink: {
          start: () => Promise.resolve(),
          turn: (_id, record) => Promise.resolve(void turns.push(record)),
          finish: (result) => Promise.resolve(void results.push(result)),
        },
      },
    );
    expect(r.output).toEqual({ kind: 'cannot', reason });
    expect(turns.flatMap((t) => t.tools).map((t) => t.input)).toEqual([
      { reason },
    ]);
    expect(results).toHaveLength(1);
    expect(results[0].output).toEqual({ kind: 'cannot', reason });
    expect(JSON.stringify(results[0].messages)).toContain(
      'Buy before earnings',
    );
  });

  it('parses the reply format', () => {
    expect(parseReply(good)).toMatchObject({
      kind: 'draft',
      name: 'Trend hold',
    });
    expect(parseReply(`${fence}js\nconst params = {};\n${fence}`)).toEqual({
      kind: 'invalid',
      why: 'the reply needs NAME: and SUMMARY: lines',
    });
  });
});

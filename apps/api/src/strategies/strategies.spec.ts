import { switchedTargets, type RebalanceContext } from '../paper/backtest';
import { MARKET_SWITCH } from './builtin';
import { StrategyError } from './contract';
import { replayViolations, strategyTargets, toStrategyContext } from './engine';
import { StrategySandbox, type LoadedStrategy } from './sandbox';

const DAY = 24 * 60 * 60 * 1000;

/** Weekday decisions at 15:00 UTC with a wavy, drifting index and changing breadth. */
function contexts(days = 520): RebalanceContext[] {
  const out: RebalanceContext[] = [];
  const closes: number[] = [];
  for (
    let d = 0, t = Date.parse('2024-01-01T15:00:00Z');
    d < days;
    d++, t += DAY
  ) {
    const weekday = new Date(t).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    const at = t;
    out.push({
      at,
      closes: new Map([['QQQ', [...closes]]]),
      indexCloses: [...closes],
      breadthPct: closes.length < 21 ? null : (closes.length * 37) % 101,
    });
    closes.push(100 + 18 * Math.sin(closes.length / 37) + closes.length * 0.03);
  }
  return out;
}

const okStrategy = (body: string) => `
const params = {};
function evaluate(ctx, p, state) {
  ${body}
  return { targets: {}, checks: [{ id: "ok", label: "ok", value: null, threshold: null, pass: true }], state: null };
}`;

describe('strategy sandbox', () => {
  let sandbox: StrategySandbox;
  let marketSwitch: LoadedStrategy;
  const ctx = toStrategyContext(contexts(40).at(-1)!);

  beforeAll(async () => {
    sandbox = await StrategySandbox.create();
    marketSwitch = sandbox.load(MARKET_SWITCH);
  });
  afterAll(() => sandbox.dispose());

  it.each([
    [
      'monthly 200-day',
      { average_days: 200, check: 'monthly', min_breadth_pct: 0 },
    ],
    [
      'daily 50-day with breadth',
      { average_days: 50, check: 'daily', min_breadth_pct: 50 },
    ],
    [
      'monthly 100-day with breadth',
      { average_days: 100, check: 'monthly', min_breadth_pct: 40 },
    ],
  ])(
    "matches the engine's switchedTargets decision for decision: %s",
    (_, p) => {
      const reference = switchedTargets(
        {
          indexAverageDays: p.average_days,
          minBreadthPct: p.min_breadth_pct,
          check: p.check as 'monthly' | 'daily',
        },
        () => new Map([['QQQ', 1]]),
      );
      const run = strategyTargets(marketSwitch, p, ['QQQ']);
      let on = 0;
      for (const c of contexts()) {
        const expected = reference(c);
        expect(run.targets(c)).toEqual(expected);
        on += expected.size;
      }
      // The path must exercise both sides of the switch, or parity proves little.
      expect(on).toBeGreaterThan(20);
      expect(on).toBeLessThan(run.decisions.length - 20);
    },
  );

  it('records the checks behind every decision, including a kept monthly reading', () => {
    const run = strategyTargets(marketSwitch, {}, ['QQQ']);
    contexts().forEach((c) => run.targets(c));
    const last = run.decisions.at(-1)!;
    expect(run.params).toEqual({
      asset: 'QQQ',
      average_days: 200,
      check: 'monthly',
      min_breadth_pct: 0,
    });
    expect(last.checks[0]).toMatchObject({
      id: 'index_above_average',
      label: 'QQQ above its 200-day average',
    });
    expect(last.checks[0].threshold).toEqual(expect.any(Number));
    const kept = run.decisions.find((d) =>
      d.checks.some((k) => k.id === 'monthly_reading'),
    );
    expect(kept?.checks.at(-1)?.label).toMatch(
      /^Switch read on \d{4}-\d{2}-\d{2} and kept for the month$/,
    );
  });

  it('replays every recorded decision exactly from its context and state', () => {
    const cs = contexts();
    const run = strategyTargets(
      marketSwitch,
      { check: 'monthly', average_days: 60 },
      ['QQQ'],
    );
    cs.forEach((c) => run.targets(c));
    const record = cs.map((c, i) => ({
      ctx: toStrategyContext(c),
      decision: run.decisions[i],
    }));
    expect(replayViolations(marketSwitch, run.params, record)).toEqual([]);
  });

  it('keeps user changes inside the declared bounds', () => {
    const err = (fn: () => unknown) => {
      try {
        fn();
      } catch (e) {
        return (e as StrategyError).code + ': ' + (e as Error).message;
      }
      return 'no error';
    };
    expect(
      err(() => strategyTargets(marketSwitch, { average_days: 400 }, ['QQQ'])),
    ).toBe('invalid_params: average_days must be between 20 and 250');
    expect(
      err(() =>
        strategyTargets(marketSwitch, { average_days: 150.5 }, ['QQQ']),
      ),
    ).toMatch(/whole number/);
    expect(
      err(() => strategyTargets(marketSwitch, { check: 'hourly' }, ['QQQ'])),
    ).toMatch(/one of monthly, daily/);
    expect(
      err(() => strategyTargets(marketSwitch, { leverage: 3 }, ['QQQ'])),
    ).toBe('invalid_params: unknown param leverage');
    expect(
      err(() => strategyTargets(marketSwitch, { asset: 'TSLA' }, ['QQQ'])),
    ).toMatch(/in the run's assets/);
  });

  it.each([
    ['the clock', 'Date.now();', /Date.now is not available/],
    ['a dateless Date', 'new Date();', /Date needs a time/],
    [
      'the real Date via its prototype',
      'new (Object.getPrototypeOf(new Date(0)).constructor)();',
      /Date needs a time/,
    ],
    ['randomness', 'Math.random();', /Math.random is not available/],
    ['the network', 'fetch("https://example.com");', /fetch/],
    ['modules', 'require("fs");', /require/],
    ['the host process', 'process.env;', /process/],
  ])('refuses %s', (_, body, message) => {
    const s = sandbox.load(okStrategy(body));
    expect(() => s.evaluate(ctx, {}, null)).toThrow(message);
  });

  it('stops a strategy that runs forever or eats memory', () => {
    const loop = sandbox.load(okStrategy('while (true) {}'));
    expect(() => loop.evaluate(ctx, {}, null)).toThrow(
      expect.objectContaining({ code: 'over_budget' }) as Error,
    );
    const hog = sandbox.load(
      // Doubling a string reaches the memory limit in a few steps; filling arrays
      // trips the same guard but takes seconds to unwind.
      okStrategy('let s = "x"; while (true) s += s;'),
    );
    expect(() => hog.evaluate(ctx, {}, null)).toThrow(StrategyError);
    // The sandbox still works afterwards.
    expect(
      marketSwitch.evaluate(
        ctx,
        { asset: 'QQQ', average_days: 20, check: 'daily', min_breadth_pct: 0 },
        null,
      ).checks,
    ).toHaveLength(1);
  });

  it('forgets globals between decisions, so recorded state is the only memory', () => {
    const counter = sandbox.load(`
      const params = {};
      var calls = 0;
      function evaluate(ctx, p, state) {
        calls++;
        return { targets: {}, checks: [{ id: "calls", label: "calls", value: calls, threshold: null, pass: true }], state: null };
      }`);
    expect(counter.evaluate(ctx, {}, null).checks[0].value).toBe(1);
    expect(counter.evaluate(ctx, {}, null).checks[0].value).toBe(1);
  });

  it('refuses malformed schemas and decisions instead of trading on them', () => {
    expect(() =>
      sandbox.load(
        'const params = { x: { type: "integer", label: "x", min: 0, max: 5, default: 9 } }; function evaluate() {}',
      ),
    ).toThrow('param x: must be between 0 and 5');
    expect(() =>
      sandbox.load(
        'const params = { x: { type: "integer", label: "x", min: 0, max: 5, default: 1, secret: 1 } }; function evaluate() {}',
      ),
    ).toThrow('param x: unknown secret');
    expect(() => sandbox.load('function evaluate() {}')).toThrow(
      expect.objectContaining({
        code: 'invalid_source',
        message: "call: 'params' is not defined",
      }) as Error,
    );
    const decide = (result: string) =>
      sandbox
        .load(`const params = {}; function evaluate() { return ${result}; }`)
        .evaluate(ctx, {}, null);
    const check =
      '[{ id: "a", label: "a", value: null, threshold: null, pass: true }]';
    expect(() =>
      decide(`{ targets: { QQQ: 1.5 }, checks: ${check}, state: null }`),
    ).toThrow('weight for QQQ must be 0 to 1');
    expect(() =>
      decide(`{ targets: { TSLA: 1 }, checks: ${check}, state: null }`),
    ).toThrow("TSLA is not in the run's assets");
    expect(() => decide(`{ targets: {}, checks: [], state: null }`)).toThrow(
      'every decision needs at least one check',
    );
    expect(() =>
      decide(`{ targets: {}, checks: ${check}, state: null, order: "buy" }`),
    ).toThrow('unknown order');
    expect(() =>
      decide(
        `{ targets: {}, checks: ${check}, state: { big: "x".repeat(5000) } }`,
      ),
    ).toThrow('state over 4096 bytes');
    // Every decision is retained, so checks and labels stay small.
    const many = (n: number) =>
      `Array.from({ length: ${n} }, (_, i) => ({ id: "c" + i, label: "x", value: null, threshold: null, pass: true }))`;
    expect(() =>
      decide(`{ targets: {}, checks: ${many(24)}, state: null }`),
    ).not.toThrow();
    expect(() =>
      decide(`{ targets: {}, checks: ${many(25)}, state: null }`),
    ).toThrow('at most 24 checks');
    expect(() =>
      decide(
        `{ targets: {}, checks: [{ id: "a", label: "x".repeat(161), value: null, threshold: null, pass: true }], state: null }`,
      ),
    ).toThrow('check a label over 160 characters');
    expect(() =>
      decide(
        `{ targets: {}, checks: [{ id: "a", label: "a", value: null, threshold: null, pass: true, note: "x" }], state: null }`,
      ),
    ).toThrow('check a has unknown note');
    expect(() =>
      decide(
        `{ targets: {}, checks: [{ id: "a", label: "a", value: null, threshold: null, pass: true, }], state: null, junk: "x".repeat(20000) }`,
      ),
    ).toThrow('decision over 16 KB');
  });
});

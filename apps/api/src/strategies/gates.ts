import type { GateReport, GateResult, PeriodRow } from '../../types/strategies';
import { buyAndHold } from '../paper/backtest';
import { resolveParams, StrategyError } from './contract';
import {
  backtestStrategy,
  replayViolations,
  type StrategyBacktest,
  type StrategyData,
} from './engine';
import { span, turnoverPerYear, windowStats, YEAR } from './gate-stats';
import type { LoadedStrategy, StrategySandbox } from './sandbox';
import { startSweep, type SweepHelpers, withDeadline } from './sweep';

export { windowStats } from './gate-stats';
export { sweepSettings } from './sweep';

/**
 * The gates every new strategy version passes before a user can approve it
 * (docs/strategy-templates.md, "Gates"): it loads, every decision replays
 * exactly, every allowed setting runs with valid decisions, and its
 * behaviour is reported against buy-and-hold over separate periods. The paper
 * run and the user's approval come after, outside this runner.
 */

/** gates-v3 dropped the trading-cost budget: backtests fill without costs. */
export const GATE_RUNNER = 'gates-v3';
const MAX_SOURCE_BYTES = 32 * 1024;
/** Strategy backtests charge no trading costs, so the baseline they are compared with charges none either. */
const FRICTIONLESS = { frictionless: true };
/** Wall-clock budget for one gate run; each sandbox call has its own smaller one. */
export const MAX_GATES_MS = 5 * 60_000;

export interface GateOptions {
  /** Reporting window; candles before `from` are warm-up only. */
  from: number;
  to: number;
  /** Drafts tried so far, counting this one. */
  variantsTried: number;
  /** Window for the param sweep; defaults to the reporting window. */
  sweep?: { from: number; to: number };
  periods?: { label: string; from: string; to: string }[];
  stressYears?: number[];
  indexTicker?: string;
  /** Total wall-clock budget across every evaluation. Default MAX_GATES_MS. */
  maxMs?: number;
}

export const DEFAULT_PERIODS = [
  { label: '2000–2007', from: '2000-01-01', to: '2008-01-01' },
  { label: '2008–2016', from: '2008-01-01', to: '2017-01-01' },
  { label: '2017–now', from: '2017-01-01', to: '2100-01-01' },
];

/**
 * Runs every gate. With `helpers`, the param sweep starts in other threads
 * while this one backtests and replays the defaults, then this thread takes
 * whatever settings are left. Results do not depend on which thread ran them.
 */
export async function runGates(
  sandbox: StrategySandbox,
  source: string,
  data: StrategyData,
  options: GateOptions,
  helpers?: SweepHelpers,
): Promise<GateReport> {
  const assets = data.assets.map((a) => a.asset);
  const window = { from: options.from, to: options.to };
  const report: GateReport = {
    runner: GATE_RUNNER,
    hash: '',
    assets,
    index: options.indexTicker ?? 'QQQ',
    window: { from: iso(window.from), to: iso(window.to) },
    variantsTried: options.variantsTried,
    turnoverPerYear: null,
    passed: false,
    gates: [],
    warnings: [],
    defaults: null,
    replay: null,
    sweep: [],
    periods: [],
    stressYears: [],
    fills: null,
    latest: null,
  };
  const gate = (id: GateResult['id'], pass: boolean, summary: string) =>
    report.gates.push({ id, pass, summary });
  const skipAfter = (failed: string) => {
    for (const id of ['loads', 'replay', 'sweep', 'backtest'] as const)
      if (!report.gates.some((g) => g.id === id))
        gate(id, false, `Not run: ${failed} failed.`);
    return report;
  };

  // 1. Loads.
  let loaded: LoadedStrategy;
  try {
    if (Buffer.byteLength(source) > MAX_SOURCE_BYTES)
      throw new StrategyError(
        'invalid_source',
        `source is over ${MAX_SOURCE_BYTES / 1024} KB`,
      );
    loaded = sandbox.load(source);
    report.hash = loaded.hash;
    report.defaults = resolveParams(loaded.schema, {}, assets);
  } catch (e) {
    gate('loads', false, `It does not load: ${message(e)}.`);
    return skipAfter('loading');
  }
  gate(
    'loads',
    true,
    `It compiles, declares ${Object.keys(loaded.schema).length} params with valid bounds, and its defaults are allowed.`,
  );

  const deadlineAt = Date.now() + (options.maxMs ?? MAX_GATES_MS);
  const strategy = withDeadline(loaded, deadlineAt);

  // The sweep starts first so helper threads work while this one runs the defaults.
  const sweep = startSweep({
    loaded,
    source,
    data,
    assets,
    mainWindow: window,
    window: options.sweep ?? window,
    deadlineAt,
    helpers,
  });

  // The defaults run feeds the replay and backtest gates.
  let main: StrategyBacktest;
  try {
    main = backtestStrategy(strategy, {}, data, window, true);
  } catch (e) {
    await sweep.stop();
    gate(
      'replay',
      false,
      `Not run: the default setting failed: ${message(e)}.`,
    );
    gate('backtest', false, `The default setting failed: ${message(e)}.`);
    return skipAfter('the default setting');
  }

  // 2. Replay.
  const mismatches = replayViolations(strategy, main.params, main.record ?? []);
  report.replay = {
    decisions: main.decisions.length,
    mismatches: mismatches.length,
  };
  gate(
    'replay',
    mismatches.length === 0 && main.decisions.length > 0,
    mismatches.length
      ? `${mismatches.length} of ${main.decisions.length} decisions came out differently when replayed alone, first on ${iso(mismatches[0])}. The strategy depends on something besides its context, params and state.`
      : `All ${main.decisions.length} decisions replayed exactly from their recorded context and state.`,
  );
  main.record = undefined;

  // 3. Param sweep: this thread takes what the helpers have not claimed.
  const swept = await sweep.finish(main);
  report.sweep.push(...swept.rows);
  report.warnings.push(...swept.warnings);
  const broken = report.sweep.filter((r) => r.error);
  gate(
    'sweep',
    !broken.length,
    broken.length
      ? `${broken.length} of ${report.sweep.length} allowed settings failed, such as ${broken[0].label}: ${broken[0].error}.`
      : `All ${report.sweep.length} settings at the edges and middle of each param's range ran with valid decisions.`,
  );

  // 4. Backtest against baselines.
  report.fills = main.fills;
  report.turnoverPerYear = turnoverPerYear(main);
  const last = main.decisions.at(-1);
  if (last)
    report.latest = {
      at: new Date(last.at).toISOString(),
      targets: last.targets,
      checks: last.checks,
    };
  const full = windowStats(main.equity, window, main.changes);
  const hold = windowStats(
    buyAndHold(data.assets, window.from, window.to, FRICTIONLESS),
    window,
  );
  report.periods.push({
    label: 'Full',
    from: iso(window.from),
    to: iso(window.to),
    strategy: full,
    buyAndHold: hold,
  });
  const clip = (from: string, to: string) => ({
    from: Math.max(Date.parse(from), window.from),
    to: Math.min(Date.parse(to), window.to),
  });
  const row = (label: string, from: string, to: string): PeriodRow => {
    const w = clip(from, to);
    return {
      label,
      from: iso(w.from),
      to: iso(w.to),
      strategy:
        w.from < w.to ? windowStats(main.equity, w, main.changes) : null,
      buyAndHold:
        w.from < w.to
          ? windowStats(buyAndHold(data.assets, w.from, w.to, FRICTIONLESS), w)
          : null,
    };
  };
  for (const p of options.periods ?? DEFAULT_PERIODS)
    report.periods.push(row(p.label, p.from, p.to));
  for (const y of options.stressYears ?? [2008, 2020, 2022])
    report.stressYears.push(row(String(y), `${y}-01-01`, `${y + 1}-01-01`));
  const enough = main.decisions.length >= 250 && full !== null;
  gate(
    'backtest',
    enough,
    enough
      ? `Backtested ${main.decisions.length} daily decisions from ${report.window.from} with ${main.fills} fills, next to buy-and-hold of the same assets.`
      : `Only ${main.decisions.length} decisions: under a year of history is too little to judge.`,
  );

  if (full && hold && full.maxDrawdownPct > hold.maxDrawdownPct + 5)
    report.warnings.push(
      `Its worst drop (${full.maxDrawdownPct.toFixed(0)}%) was deeper than buying and holding the same assets (${hold.maxDrawdownPct.toFixed(0)}%).`,
    );
  if (full && full.investedPct < 5)
    report.warnings.push(
      `It held anything only ${full.investedPct.toFixed(1)}% of the time.`,
    );
  if (span(main.equity) < 5 * YEAR)
    report.warnings.push(
      'Less than five years of history: one market regime can decide the result.',
    );
  if (options.variantsTried >= 5)
    report.warnings.push(
      `This is draft ${options.variantsTried}. Each try is another chance to fit the past by luck.`,
    );
  report.passed = report.gates.every((g) => g.pass);
  return report;
}

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

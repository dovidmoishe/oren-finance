import type {
  GateReport,
  GateResult,
  PeriodRow,
  SweepRow,
  WindowStats,
} from '../../types/strategies';
import { buyAndHold, type EquityPoint } from '../paper/backtest';
import {
  type ParamSchema,
  type Params,
  resolveParams,
  StrategyError,
} from './contract';
import {
  backtestStrategy,
  replayViolations,
  type StrategyBacktest,
  type StrategyData,
} from './engine';
import type { LoadedStrategy, StrategySandbox } from './sandbox';

/**
 * The gates every new strategy version passes before a user can approve it
 * (docs/strategy-templates.md, "Gates"): it loads, every decision replays
 * exactly, every allowed setting runs without errors and within the trading-cost budget, and its
 * behaviour is reported against buy-and-hold over separate periods. The paper
 * run and the user's approval come after, outside this runner.
 */

export const GATE_RUNNER = 'gates-v2';
const DAY = 24 * 60 * 60 * 1000;
const YEAR = 365.25 * DAY;
const MAX_SOURCE_BYTES = 32 * 1024;
const MAX_SWEEP = 24;
/** Wall-clock budget for one gate run; each sandbox call has its own smaller one. */
export const MAX_GATES_MS = 5 * 60_000;

export interface GateOptions {
  /** Reporting window; candles before `from` are warm-up only. */
  from: number;
  to: number;
  /** Drafts tried so far, counting this one. */
  variantsTried: number;
  /**
   * Trading-cost budget: the most any allowed setting may spend on trading
   * costs a year, as a share of average equity. Default 3%. Strategies may
   * trade as often as their idea needs, as long as trading pays for itself
   * within this budget at the assets' real round-trip costs.
   */
  maxCostPctPerYear?: number;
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

/** A sweep setting: a label for the report and the params it overrides. */
export interface SweepSetting {
  label: string;
  params: Params;
}

/**
 * Sweep settings shared between the gate thread and its helpers. Each thread
 * claims the next setting with an atomic counter, so none waits on another.
 * `claimed` and `cancelled` live in one SharedArrayBuffer of two Int32 slots.
 */
export interface SweepShare {
  settings: SweepSetting[];
  window: { from: number; to: number };
  deadlineAt: number;
  shared: SharedArrayBuffer;
}

export function newSweepShare(
  settings: SweepSetting[],
  window: { from: number; to: number },
  deadlineAt: number,
): SweepShare {
  return {
    settings,
    window,
    deadlineAt,
    shared: new SharedArrayBuffer(2 * Int32Array.BYTES_PER_ELEMENT),
  };
}

/** The next unclaimed setting's index, or null once all are claimed or the run is cancelled. */
export function claimSetting(share: SweepShare): number | null {
  const slots = new Int32Array(share.shared);
  if (Atomics.load(slots, 1)) return null;
  const i = Atomics.add(slots, 0, 1);
  return i < share.settings.length ? i : null;
}

export function cancelSweep(share: SweepShare) {
  Atomics.store(new Int32Array(share.shared), 1, 1);
}

/** Runs settings in other threads while this one backtests the defaults. */
export interface SweepHelpers {
  /** Starts helping; resolves with the rows the helpers finished, by setting index. */
  help(source: string, share: SweepShare): Promise<Map<number, SweepRow>>;
}

const OUT_OF_TIME =
  'the gates ran out of time; every setting replays years of daily decisions, so fewer params mean fewer settings to test';

/** Stops a gate run between evaluations once its total budget is spent or the sweep is cancelled. */
export function withDeadline(
  strategy: LoadedStrategy,
  deadlineAt: number,
  share?: SweepShare,
): LoadedStrategy {
  const slots = share ? new Int32Array(share.shared) : null;
  return {
    ...strategy,
    evaluate: (ctx, params, state) => {
      if (slots && Atomics.load(slots, 1))
        throw new StrategyError('over_budget', 'the sweep was cancelled');
      if (Date.now() > deadlineAt)
        throw new StrategyError('over_budget', OUT_OF_TIME);
      return strategy.evaluate(ctx, params, state);
    },
  };
}

/** Backtests one sweep setting; a failing setting becomes a row with its error. */
export function sweepRow(
  strategy: LoadedStrategy,
  setting: SweepSetting,
  data: StrategyData,
  window: { from: number; to: number },
): SweepRow {
  try {
    return rowOf(
      setting.label,
      backtestStrategy(strategy, setting.params, data, window),
      window,
    );
  } catch (e) {
    return {
      params: setting.params,
      label: setting.label,
      error: message(e),
      fills: 0,
      fillsPerYear: 0,
      costPctPerYear: 0,
      turnoverPerYear: 0,
      stats: null,
    };
  }
}

function rowOf(
  label: string,
  run: StrategyBacktest,
  window: { from: number; to: number },
): SweepRow {
  const years = span(run.equity) / YEAR;
  return {
    params: run.params,
    label,
    error: null,
    fills: run.fills,
    fillsPerYear: years > 0 ? run.fills / years : 0,
    ...costRates(run),
    stats: windowStats(run.equity, window, run.changes),
  };
}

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
  const maxCostPctPerYear = options.maxCostPctPerYear ?? 3;
  const window = { from: options.from, to: options.to };
  const report: GateReport = {
    runner: GATE_RUNNER,
    hash: '',
    assets,
    index: options.indexTicker ?? 'QQQ',
    window: { from: iso(window.from), to: iso(window.to) },
    variantsTried: options.variantsTried,
    maxCostPctPerYear,
    roundTripBps: Object.fromEntries(
      data.assets.map((a) => [a.asset, a.roundTripBps]),
    ),
    costPctPerYear: null,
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
  // A setting that resolves to the defaults over the same window reuses that run.
  const sweepWindow = options.sweep ?? window;
  const defaultsKey = JSON.stringify(report.defaults);
  const settings = sweepSettings(loaded.schema, assets);
  const reusesMain = (s: SweepSetting) =>
    sweepWindow.from === window.from &&
    sweepWindow.to === window.to &&
    JSON.stringify(resolveParams(loaded.schema, s.params, assets)) ===
      defaultsKey;
  const share = newSweepShare(
    settings.filter((s) => !reusesMain(s)),
    sweepWindow,
    deadlineAt,
  );
  const helped =
    helpers?.help(source, share) ??
    Promise.resolve(new Map<number, SweepRow>());
  const stopHelpers = async () => {
    cancelSweep(share);
    await helped.catch(() => undefined);
  };

  // The defaults run feeds the replay and backtest gates.
  let main: StrategyBacktest;
  try {
    main = backtestStrategy(strategy, {}, data, window, true);
  } catch (e) {
    await stopHelpers();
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
  const mine = new Map<number, SweepRow>();
  const local = withDeadline(loaded, deadlineAt, share);
  for (let i = claimSetting(share); i !== null; i = claimSetting(share))
    mine.set(i, sweepRow(local, share.settings[i], data, sweepWindow));
  let theirs: Map<number, SweepRow>;
  try {
    theirs = await helped;
  } catch (e) {
    // A helper thread died: its settings have no result, so the sweep cannot pass.
    theirs = new Map();
    report.warnings.push(`A sweep thread failed: ${message(e)}.`);
  }
  let shared = 0;
  for (const s of settings) {
    if (reusesMain(s)) {
      report.sweep.push(rowOf(s.label, main, sweepWindow));
      continue;
    }
    const i = shared++;
    report.sweep.push(
      mine.get(i) ??
        theirs.get(i) ?? {
          params: s.params,
          label: s.label,
          error: 'its sweep thread stopped before it finished',
          fills: 0,
          fillsPerYear: 0,
          costPctPerYear: 0,
          turnoverPerYear: 0,
          stats: null,
        },
    );
  }
  const broken = report.sweep.filter((r) => r.error);
  const churny = report.sweep.filter(
    (r) => !r.error && r.costPctPerYear > maxCostPctPerYear,
  );
  gate(
    'sweep',
    !broken.length && !churny.length,
    broken.length
      ? `${broken.length} of ${report.sweep.length} allowed settings failed, such as ${broken[0].label}: ${broken[0].error}.`
      : churny.length
        ? `${churny.length} of ${report.sweep.length} allowed settings spend more on trading than the budget, such as ${churny[0].label}: ${churny[0].costPctPerYear.toFixed(2)}% of the money a year in trading costs (${churny[0].fillsPerYear.toFixed(0)} fills, turnover ${churny[0].turnoverPerYear.toFixed(1)}x), over the ${maxCostPctPerYear}% budget.`
        : `All ${report.sweep.length} settings at the edges and middle of each param's range ran with valid decisions, spending at most ${Math.max(...report.sweep.map((r) => r.costPctPerYear)).toFixed(2)}% of the money a year on trading (budget ${maxCostPctPerYear}%).`,
  );

  // 4. Backtest against baselines.
  report.fills = main.fills;
  const rates = costRates(main);
  report.costPctPerYear = rates.costPctPerYear;
  report.turnoverPerYear = rates.turnoverPerYear;
  if (rates.costPctPerYear > 1)
    report.warnings.push(
      `Trading costs take about ${rates.costPctPerYear.toFixed(1)}% of the money a year at these assets' costs (turnover ${rates.turnoverPerYear.toFixed(0)}x a year).`,
    );
  const last = main.decisions.at(-1);
  if (last)
    report.latest = {
      at: new Date(last.at).toISOString(),
      targets: last.targets,
      checks: last.checks,
    };
  const full = windowStats(main.equity, window, main.changes);
  const hold = windowStats(
    buyAndHold(data.assets, window.from, window.to),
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
          ? windowStats(buyAndHold(data.assets, w.from, w.to), w)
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

/** Trading cost and turnover per year, against the run's average equity. */
function costRates(run: {
  equity: EquityPoint[];
  costUsdc: number;
  tradedUsdc: number;
}) {
  const years = span(run.equity) / YEAR;
  const average =
    run.equity.reduce((s, p) => s + p.equityUsdc, 0) /
    Math.max(1, run.equity.length);
  if (years <= 0 || average <= 0)
    return { costPctPerYear: 0, turnoverPerYear: 0 };
  return {
    costPctPerYear: (100 * run.costUsdc) / average / years,
    turnoverPerYear: run.tradedUsdc / average / years,
  };
}

/** Defaults, then each param at its minimum, middle and maximum (or each option), then all at their minimums and maximums. */
export function sweepSettings(
  schema: ParamSchema,
  assets: string[],
): SweepSetting[] {
  const out: SweepSetting[] = [{ label: 'the defaults', params: {} }];
  const low: Params = {};
  const high: Params = {};
  for (const [name, spec] of Object.entries(schema)) {
    if (spec.type === 'integer' || spec.type === 'number') {
      const mid = snap(spec, (spec.min + spec.max) / 2);
      out.push(
        { label: `${name} at its minimum`, params: { [name]: spec.min } },
        { label: `${name} in the middle`, params: { [name]: mid } },
        { label: `${name} at its maximum`, params: { [name]: spec.max } },
      );
      low[name] = spec.min;
      high[name] = spec.max;
    } else if (spec.type === 'enum') {
      for (const o of spec.options)
        out.push({ label: `${name} = ${o}`, params: { [name]: o } });
    } else {
      for (const a of assets.slice(0, 5))
        out.push({ label: `${name} = ${a}`, params: { [name]: a } });
    }
  }
  if (Object.keys(low).length > 1)
    out.push(
      { label: 'every number at its minimum', params: low },
      { label: 'every number at its maximum', params: high },
    );
  // Settings that resolve to the same values (such as an option equal to the default) run once.
  const defaults = Object.fromEntries(
    Object.entries(schema).map(([name, spec]) => [name, spec.default]),
  );
  const seen = new Set<string>();
  return out
    .filter((s) => {
      const key = JSON.stringify(
        Object.entries({ ...defaults, ...s.params }).sort(([a], [b]) =>
          a.localeCompare(b),
        ),
      );
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAX_SWEEP);
}

function snap(
  spec: { type: 'integer' | 'number'; min: number; max: number; step?: number },
  value: number,
) {
  const step = spec.step ?? (spec.type === 'integer' ? 1 : 0);
  let v = step
    ? spec.min + Math.round((value - spec.min) / step) * step
    : value;
  if (spec.type === 'integer') v = Math.round(v);
  return Math.min(spec.max, Math.max(spec.min, v));
}

/** Behaviour of an equity curve inside a window, measured from the window's first point. */
export function windowStats(
  curve: EquityPoint[],
  window: { from: number; to: number },
  changes?: number[],
): WindowStats | null {
  const pts = curve.filter((p) => p.at >= window.from && p.at < window.to);
  if (pts.length < 2) return null;
  const start = pts[0].equityUsdc;
  const end = pts.at(-1)!.equityUsdc;
  const years = span(pts) / YEAR;
  let peak = start;
  let drop = 0;
  for (const p of pts) {
    peak = Math.max(peak, p.equityUsdc);
    drop = Math.max(drop, 1 - p.equityUsdc / peak);
  }
  const stats: WindowStats = {
    returnPct: 100 * (end / start - 1),
    cagrPct: years > 0 ? 100 * ((end / start) ** (1 / years) - 1) : 0,
    maxDrawdownPct: 100 * drop,
    investedPct: (100 * pts.filter((p) => p.positions > 0).length) / pts.length,
  };
  if (changes)
    stats.changesPerYear =
      years > 0
        ? changes.filter((t) => t >= pts[0].at && t <= pts.at(-1)!.at).length /
          years
        : 0;
  return stats;
}

const span = (pts: EquityPoint[]) =>
  pts.length > 1 ? pts.at(-1)!.at - pts[0].at : 0;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

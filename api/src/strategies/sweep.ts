import type { SweepRow } from '../../types/strategies';
import {
  type ParamSchema,
  type Params,
  resolveParams,
  StrategyError,
} from './contract';
import {
  backtestStrategy,
  type StrategyBacktest,
  type StrategyData,
} from './engine';
import { costRates, span, windowStats, YEAR } from './gate-stats';
import type { LoadedStrategy } from './sandbox';

/**
 * The param sweep gate's scheduling: which settings to try, and running them
 * across the gate thread and its helper threads. Results do not depend on
 * which thread ran a setting.
 */

const MAX_SWEEP = 24;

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
 * Starts the sweep: helpers begin claiming settings at once, while the caller
 * runs the defaults. `finish` then takes what is left on this thread and
 * returns every row in sweep order. A setting that resolves to the defaults
 * over the same window reuses the defaults run.
 */
export function startSweep(args: {
  loaded: LoadedStrategy;
  source: string;
  data: StrategyData;
  assets: string[];
  mainWindow: { from: number; to: number };
  window: { from: number; to: number };
  deadlineAt: number;
  helpers?: SweepHelpers;
}) {
  const { loaded, data, window } = args;
  const defaultsKey = JSON.stringify(
    resolveParams(loaded.schema, {}, args.assets),
  );
  const settings = sweepSettings(loaded.schema, args.assets);
  const reusesMain = (s: SweepSetting) =>
    window.from === args.mainWindow.from &&
    window.to === args.mainWindow.to &&
    JSON.stringify(resolveParams(loaded.schema, s.params, args.assets)) ===
      defaultsKey;
  const share = newSweepShare(
    settings.filter((s) => !reusesMain(s)),
    window,
    args.deadlineAt,
  );
  const helped =
    args.helpers?.help(args.source, share) ??
    Promise.resolve(new Map<number, SweepRow>());

  return {
    /** Cancels the helpers' work and waits for them to stop. */
    async stop() {
      cancelSweep(share);
      await helped.catch(() => undefined);
    },
    async finish(
      main: StrategyBacktest,
    ): Promise<{ rows: SweepRow[]; warnings: string[] }> {
      const warnings: string[] = [];
      const mine = new Map<number, SweepRow>();
      const local = withDeadline(loaded, args.deadlineAt, share);
      for (let i = claimSetting(share); i !== null; i = claimSetting(share))
        mine.set(i, sweepRow(local, share.settings[i], data, window));
      let theirs: Map<number, SweepRow>;
      try {
        theirs = await helped;
      } catch (e) {
        // A helper thread died: its settings have no result, so the sweep cannot pass.
        theirs = new Map();
        warnings.push(`A sweep thread failed: ${message(e)}.`);
      }
      let shared = 0;
      const rows = settings.map((s): SweepRow => {
        if (reusesMain(s)) return rowOf(s.label, main, window);
        const i = shared++;
        return (
          mine.get(i) ??
          theirs.get(i) ??
          failedRow(s, 'its sweep thread stopped before it finished')
        );
      });
      return { rows, warnings };
    },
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

function failedRow(setting: SweepSetting, error: string): SweepRow {
  return {
    params: setting.params,
    label: setting.label,
    error,
    fills: 0,
    fillsPerYear: 0,
    costPctPerYear: 0,
    turnoverPerYear: 0,
    stats: null,
  };
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

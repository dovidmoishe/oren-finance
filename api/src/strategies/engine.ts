import type { MarketCandle } from '../../types/market';
import {
  simulateWeights,
  type BacktestAsset,
  type EquityPoint,
  type RebalanceContext,
} from '../paper/backtest';
import {
  type Decision,
  type Params,
  type StrategyContext,
  type StrategyState,
  resolveParams,
} from './contract';
import type { LoadedStrategy } from './sandbox';

export interface RecordedDecision extends Decision {
  at: number;
  /** State the strategy was handed, so any decision can be replayed alone. */
  stateIn: StrategyState;
}

export function toStrategyContext(ctx: RebalanceContext): StrategyContext {
  return {
    at: ctx.at,
    closes: Object.fromEntries(ctx.closes),
    indexCloses: ctx.indexCloses,
    breadthPct: ctx.breadthPct,
  };
}

/** The smallest move in one asset's weight that counts as a change of holdings. */
export const TARGET_CHANGE = 0.02;

/**
 * Whether the targets changed the holdings, the one rule both the backtest's
 * changes a year and the Re-tester's count use, so the two measure the same thing.
 */
export function targetsMoved(
  previous: Record<string, number>,
  next: Record<string, number>,
): boolean {
  return [...new Set([...Object.keys(previous), ...Object.keys(next)])].some(
    (a) => Math.abs((next[a] ?? 0) - (previous[a] ?? 0)) > TARGET_CHANGE,
  );
}
/**
 * Adapts a sandboxed strategy to the backtest engine's `targets` callback.
 * It carries the strategy's state from one decision to the next and records
 * every decision with its checks, the raw material for explanations. Build a
 * fresh one for every run.
 */
export function strategyTargets(
  strategy: LoadedStrategy,
  given: Params,
  universe: string[],
) {
  const params = resolveParams(strategy.schema, given, universe);
  const decisions: RecordedDecision[] = [];
  let state: StrategyState = null;
  const targets = (ctx: RebalanceContext) => {
    const stateIn = state;
    const d = strategy.evaluate(toStrategyContext(ctx), params, stateIn);
    state = d.state;
    decisions.push({ ...d, at: ctx.at, stateIn });
    return new Map(Object.entries(d.targets));
  };
  return { targets, decisions, params };
}

/**
 * The replay gate. Look-ahead is ruled out by construction: the engine hands
 * a strategy only candles completed before the decision, and the sandbox has
 * no other way to read data. What remains is hidden dependence, on anything
 * but the context, params and recorded state. Each decision is replayed alone
 * and must match exactly, which is also what lets Oren re-explain any past
 * decision from its record.
 */
export function replayViolations(
  strategy: LoadedStrategy,
  params: Params,
  record: { ctx: StrategyContext; decision: RecordedDecision }[],
): number[] {
  return record
    .filter(({ ctx, decision: d }) => {
      const again = strategy.evaluate(ctx, params, d.stateIn);
      return (
        JSON.stringify(again) !==
        JSON.stringify({ targets: d.targets, checks: d.checks, state: d.state })
      );
    })
    .map(({ decision }) => decision.at);
}

export interface StrategyData {
  /** The run's assets, with daily (and session) candles. */
  assets: BacktestAsset[];
  /** Daily candles of the market index (QQQ). */
  index: MarketCandle[];
}

export interface StrategyBacktest {
  params: Params;
  equity: EquityPoint[];
  fills: number;
  /** Paid to trading costs against frictionless fills. */
  costUsdc: number;
  tradedUsdc: number;
  /** Decision times where any target weight moved by more than 2% of equity. */
  changes: number[];
  decisions: RecordedDecision[];
  /** Each decision with the exact context it saw, kept only when asked (it is large). */
  record?: { ctx: StrategyContext; decision: RecordedDecision }[];
}

/**
 * Backtests a sandboxed strategy on the engine's daily clock, fills and costs:
 * one decision at the first regular-session hour of each trading day, filled
 * at the next open. Throws the strategy's own error if any decision fails.
 */
export function backtestStrategy(
  strategy: LoadedStrategy,
  given: Params,
  data: StrategyData,
  window: { from: number; to: number },
  keepRecord = false,
): StrategyBacktest {
  const universe = data.assets.map((a) => a.asset);
  const run = strategyTargets(strategy, given, universe);
  const record: StrategyBacktest['record'] = keepRecord ? [] : undefined;
  const changes: number[] = [];
  let previous: Record<string, number> = {};
  const { equity, fills, costUsdc, tradedUsdc } = simulateWeights(data.assets, {
    ...window,
    index: data.index,
    schedule: 'daily',
    targets: (ctx) => {
      const out = run.targets(ctx);
      const d = run.decisions.at(-1)!;
      record?.push({ ctx: toStrategyContext(ctx), decision: d });
      if (targetsMoved(previous, d.targets)) changes.push(ctx.at);
      previous = d.targets;
      return out;
    },
  });
  return {
    params: run.params,
    equity,
    fills,
    costUsdc,
    tradedUsdc,
    changes,
    decisions: run.decisions,
    record,
  };
}

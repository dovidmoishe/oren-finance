import { aboveAverage } from '../../../paper/swing';
import { BUILTINS } from '../../builtin';
import { type Params, type StrategyState, resolveParams } from '../../contract';
import type { LoadedStrategy } from '../../sandbox';
import { type Window, decisionAt } from './dataset';
import type { PointInTime } from './point-in-time';
import type { Schedule } from './portfolio';

/**
 * The arms compared on one window. Each turns what was knowable after a
 * session's close into target weights; none sees the portfolio, the costs
 * or anything later than the decision time. A model challenger plugs in
 * the same way: a function from the point-in-time view to weights.
 */
export interface DecisionInput {
  date: string;
  at: number;
  view: PointInTime;
}

export type Decide = (input: DecisionInput) => Record<string, number> | null;

export interface Arm {
  id: string;
  description: string;
  decide: () => Decide;
}

export const cashArm: Arm = {
  id: 'cash',
  description: 'Holds the starting USDC and never trades.',
  decide: () => () => null,
};

export function buyAndHoldArm(asset: string): Arm {
  return {
    id: 'buy_and_hold',
    description: `Buys ${asset} with all capital and holds it. A skipped first fill is retried at the next session; after that the 2% band means it never trades.`,
    decide: () => () => ({ [asset]: 1 }),
  };
}

export const equalWeightArm: Arm = {
  id: 'equal_weight',
  description:
    'Equal weights across every asset listed as of the decision, rebalanced after the first close of each month. Delisted assets stay in until the delisting is known.',
  decide: () => {
    let month = '';
    return ({ date, at, view }) => {
      if (date.slice(0, 7) === month) return null;
      month = date.slice(0, 7);
      const universe = view.universe(at);
      return Object.fromEntries(universe.map((a) => [a, 1 / universe.length]));
    };
  },
};

/** Recorded with each Oren rules decision so any decision can be explained or replayed. */
export interface RulesDecision {
  date: string;
  targets: Record<string, number>;
  checks: { id: string; pass: boolean }[];
}

/**
 * Oren's approved rules: the built-in market switch's own source, run in
 * the strategy sandbox with its default params on the index asset, exactly
 * as in the strategy gates, paper and live.
 */
export function orenRulesArm(
  strategy: LoadedStrategy,
  asset: string,
  given: Params = {},
  record?: RulesDecision[],
): Arm {
  const params = resolveParams(strategy.schema, { ...given, asset }, [asset]);
  return {
    id: 'oren_rules',
    description: `${BUILTINS['market-switch'].name} on ${asset}: ${BUILTINS['market-switch'].summary.replace('QQQ', asset)}`,
    decide: () => {
      let state: StrategyState = null;
      return ({ date, at, view }) => {
        const closes = view.closes(asset, at);
        const trend = aboveAverage(closes, 20);
        const d = strategy.evaluate(
          {
            at,
            closes: { [asset]: closes },
            indexCloses: closes,
            breadthPct: trend === null ? null : trend ? 100 : 0,
          },
          params,
          state,
        );
        state = d.state;
        record?.push({
          date,
          targets: d.targets,
          checks: d.checks.map((c) => ({ id: c.id, pass: c.pass })),
        });
        return d.targets;
      };
    },
  };
}

/** One decision per session in the window, made after its close is published. */
export function buildSchedule(
  arm: Arm,
  view: PointInTime,
  window: Window,
): Schedule {
  const decide = arm.decide();
  const schedule: Schedule = new Map();
  for (const date of view.ds.sessions) {
    if (date < window.from || date > window.to) continue;
    schedule.set(date, decide({ date, at: decisionAt(date), view }));
  }
  return schedule;
}

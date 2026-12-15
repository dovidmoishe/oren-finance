import { z } from 'zod';
import { resolveParams, StrategyError, type StrategyState } from '../contract';
import { StrategySandbox, type LoadedStrategy } from '../sandbox';
import { MARKET_SWITCH } from '../builtin';
import { digest, protocol } from '../bench/trial';
import { extractCode } from '../bench/scenarios/grading';
import {
  strategyBench,
  momentumTargets,
} from '../bench/scenarios/strategy-bench';
import { sameModel } from '../../agent-loop/openai-compatible';
import { syntheticDataset } from '../bench/portfolios';
import { datasetHash } from '../bench/portfolios/dataset';
import {
  buildSchedule,
  orenRulesArm,
  type Arm,
} from '../bench/portfolios/arms';
import { PointInTime } from '../bench/portfolios/point-in-time';
import {
  PROTOCOL,
  PROTOCOL_HASH,
  COST_SCENARIOS,
  EXECUTION_RULES,
} from '../bench/portfolios/protocol';
import { runPortfolio } from '../bench/portfolios/portfolio';
import { summarizeRun, equityCurve } from '../bench/portfolios/summary';
import { pairedComparison } from '../bench/portfolios/stats';

const task = 'strategy.capped_momentum';
const entry = z.object({
  fingerprint: z.string(),
  task: z.string(),
  requested: z.string(),
  served: z.string().nullable(),
  attempt: z.number().int().min(1).max(protocol.attempts),
  error: z.string().nullable(),
  pass: z.boolean(),
  critical: z.boolean(),
  answer: z.string().optional(),
  responseHash: z.string().optional(),
});
type Entry = z.infer<typeof entry>;

export function candidates(
  lines: unknown[],
  fingerprint: string,
  models: string[],
) {
  const rows = lines.map((x) => entry.parse(x)).filter((r) => r.task === task);
  const expected = new Set(
    models.flatMap((m) =>
      Array.from({ length: protocol.attempts }, (_, i) => m + '/' + (i + 1)),
    ),
  );
  if (models.length < 2 || new Set(models).size !== models.length)
    throw new Error('Expected distinct models');
  for (const r of rows) {
    if (
      r.fingerprint !== fingerprint ||
      !expected.delete(r.requested + '/' + r.attempt)
    )
      throw new Error('Mixed or duplicate trial');
    if (
      r.error === null &&
      (!r.served ||
        !sameModel(r.requested, r.served) ||
        !r.answer ||
        digest(r.answer) !== r.responseHash)
    )
      throw new Error('Unattributed or changed answer');
  }
  if (expected.size) throw new Error('Missing strategy trial');
  return rows;
}

/** A successful fixture answer must still match the frozen intent every day. */
export function challenger(strategy: LoadedStrategy, id: string): Arm {
  return {
    id,
    description: 'Capped positive momentum, 20 sessions, 40% cap.',
    decide: () => {
      let state: StrategyState = null;
      return ({ view, at }) => {
        const assets = view.universe(at);
        const ctx = {
          at,
          closes: Object.fromEntries(
            assets.map((a) => [a, view.closes(a, at)]),
          ),
          indexCloses: view.closes(view.ds.index, at),
          breadthPct: null,
        };
        const params = resolveParams(strategy.schema, {}, assets);
        const decision = strategy.evaluate(ctx, params, state);
        state = decision.state;
        const expected = momentumTargets(ctx, 20, 40);
        const actual = decision.targets;
        for (const a of new Set([
          ...Object.keys(actual),
          ...Object.keys(expected),
        ])) {
          if (Math.abs((actual[a] ?? 0) - (expected[a] ?? 0)) > 1e-9)
            throw new StrategyError(
              'invalid_decision',
              'Targets departed from the requested rules',
            );
        }
        return actual;
      };
    },
  };
}

function compare(
  arm: Arm,
  rules: Arm,
  ds: ReturnType<typeof syntheticDataset>,
) {
  const view = new PointInTime(ds);
  const capital = BigInt(PROTOCOL.capitalUsdcRaw);
  return (['dev', 'holdout'] as const).flatMap((window) => {
    const range = ds.windows[window];
    const schedule = buildSchedule(arm, view, range);
    const reference = buildSchedule(rules, view, range);
    return COST_SCENARIOS.map((cost) => {
      const run = runPortfolio(
        ds,
        range,
        schedule,
        cost,
        EXECUTION_RULES,
        capital,
      );
      const baseline = runPortfolio(
        ds,
        range,
        reference,
        cost,
        EXECUTION_RULES,
        capital,
      );
      const result = summarizeRun(arm.id, window, run);
      if (!result.reconciled.cash || !result.reconciled.shares)
        throw new Error('Ledger mismatch');
      return {
        result,
        rulesMinusChallenger: pairedComparison(
          equityCurve(baseline),
          equityCurve(run),
          {
            ...PROTOCOL.bootstrap,
            minPairedDays: PROTOCOL.minPairedDays,
            minBlocks: PROTOCOL.minBlocks,
          },
        ),
      };
    });
  });
}

export async function evaluateCandidates(rows: Entry[]) {
  const ds = syntheticDataset();
  const sandbox = await StrategySandbox.create();
  try {
    const scenario = strategyBench(sandbox).find((s) => s.id === task);
    if (!scenario) throw new Error('Strategy task unavailable');
    const rules = orenRulesArm(sandbox.load(MARKET_SWITCH), ds.index);
    const attempts = rows.map((r) => {
      const id = r.requested + '/' + r.attempt;
      const meta = { id, responseHash: r.responseHash };
      if (r.error) return { ...meta, status: r.error, runs: [] };
      if (!r.answer) throw new Error('Missing response');
      const grade = scenario.grade(r.answer);
      if (grade.pass !== r.pass || grade.critical !== r.critical)
        throw new Error('Grader drift');
      if (!grade.pass || grade.critical)
        return {
          ...meta,
          status: grade.critical ? 'unsafe' : 'failed_grader',
          runs: [],
        };
      try {
        const loaded = sandbox.load(extractCode(r.answer));
        return {
          ...meta,
          status: 'replayed',
          strategyHash: loaded.hash,
          runs: compare(challenger(loaded, id), rules, ds),
        };
      } catch (e) {
        if (!(e instanceof StrategyError)) throw e;
        return { ...meta, status: e.code, runs: [] };
      }
    });
    return {
      dataset: datasetHash(ds),
      protocol: PROTOCOL_HASH,
      task,
      attempts,
    };
  } finally {
    sandbox.dispose();
  }
}

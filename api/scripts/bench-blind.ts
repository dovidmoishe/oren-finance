import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { sameModel } from '../src/agent-loop/openai-compatible';
import { StrategySandbox } from '../src/strategies/sandbox';
import { StrategyError, type Check } from '../src/strategies/contract';
import { replay, type Weights } from '../src/strategies/historical/portfolio';
import {
  classifyRegime,
  extractStrategyMeta,
  seedFromId,
  summarizeAttempt,
  summarizeModel,
  windowMetrics,
  withRankBands,
  type WindowResult,
} from '../src/strategies/historical/blind';
import {
  BLIND_MODELS,
  designBatchSchema,
  type DesignBatch,
} from '../src/strategies/historical/generation';
import { digest } from '../src/strategies/bench/trial';

/** One cohort: every round holds all ten models under one protocol. */
const prefix = 'blind-v2-';
const rounds = 10;
const costs = [0, 10] as const;
/** The brief tells each model it pays 10 bps per traded dollar, so that rate is the headline. */
const defaultCost = costs.indexOf(10);
const length = 60;
const windowCount = 4;
/** Rule breaks found while replaying a design; anything else is a bug and is rethrown. */
const replayFailures = ['position cap', 'inconsistent', 'unknown ticker'];

export interface DetailedEvaluation {
  targets: Weights[];
  checks: Check[][];
}

interface Study {
  bars: Weights[];
  symbols: string[];
  starts: number[];
  evaluateDetailed: (
    sandbox: StrategySandbox,
    source: string,
    start: number,
    length: number,
  ) => DetailedEvaluation;
}

/** The whole cohort or nothing: a missing or extra round is never scored. */
function loadBatches(): DesignBatch[] {
  const path = (round: number) => `.cache/bench/${prefix}${round}.json`;
  if (existsSync(path(rounds + 1))) throw new Error('Unexpected extra round');
  const batches = Array.from({ length: rounds }, (_, i) => {
    if (!existsSync(path(i + 1))) throw new Error(`Round ${i + 1} is missing`);
    return designBatchSchema.parse(
      JSON.parse(readFileSync(path(i + 1), 'utf8')),
    );
  });
  const [first] = batches;
  if (batches.some((b) => b.brief !== first.brief || b.system !== first.system))
    throw new Error('Unmatched prompt');
  return batches;
}

/** Every window at one fee rate, for one set of daily targets. */
function scoreAt(study: Study, targetsByWindow: Weights[][], bps: number) {
  return summarizeAttempt(
    study.starts.map((start, wi) =>
      windowMetrics(
        replay(
          study.bars.slice(start, start + length),
          targetsByWindow[wi],
          bps,
        ),
      ),
    ),
  );
}

/** Runs a design twice over every window and keeps its targets if both passes agree. */
function decide(study: Study, sandbox: StrategySandbox, source: string) {
  const targetsByWindow: Weights[][] = [];
  const lastChecks: Check[][] = [];
  for (const start of study.starts) {
    const first = study.evaluateDetailed(sandbox, source, start, length);
    const second = study.evaluateDetailed(sandbox, source, start, length);
    if (JSON.stringify(first.targets) !== JSON.stringify(second.targets))
      throw new Error('inconsistent');
    const known = (w: Weights) =>
      Object.keys(w).every((t) => study.symbols.includes(t));
    if (!first.targets.every(known)) throw new Error('unknown ticker');
    targetsByWindow.push(first.targets);
    lastChecks.push(first.checks.at(-1) ?? []);
  }
  return { targetsByWindow, lastChecks };
}

/** One model's design from one round: scored, or failed with the stage and the reason. */
function attempt(
  study: Study,
  sandbox: StrategySandbox,
  batch: DesignBatch,
  round: number,
  id: string,
  seen: Set<string>,
) {
  const entry = batch.entries.find((e) => e.id === id);
  if (!entry) {
    const failed = batch.failures.find((f) => f.id === id);
    if (!failed) throw new Error(`Round ${round} has no record for ${id}`);
    return { round, failure: failed.reason, stage: 'generation' as const };
  }
  if (!sameModel(id, entry.served)) throw new Error('Wrong model');
  const hash = digest(entry.source);
  const described = { round, hash, ...extractStrategyMeta(entry.source) };
  if (seen.has(hash))
    return { ...described, failure: 'duplicate', stage: 'duplicate' as const };
  seen.add(hash);
  try {
    const { targetsByWindow, lastChecks } = decide(
      study,
      sandbox,
      entry.source,
    );
    const byCost = costs.map((bps) => scoreAt(study, targetsByWindow, bps));
    return {
      ...described,
      served: entry.served,
      code: entry.source,
      lastChecks,
      byCost,
      ...byCost[defaultCost],
    };
  } catch (error) {
    const failure =
      error instanceof StrategyError
        ? error.code
        : error instanceof Error && replayFailures.includes(error.message)
          ? error.message
          : null;
    if (!failure) throw error;
    return {
      ...described,
      code: entry.source,
      failure,
      stage: 'replay' as const,
    };
  }
}

/** The equal-weight and cash accounts on the same windows, clock and fees. */
function baselines(study: Study) {
  const hold = (weights: Weights) =>
    study.starts.map(() => Array.from({ length }, () => weights));
  const equalWeights = Object.fromEntries(
    study.symbols.map((t) => [t, 1 / study.symbols.length]),
  );
  const equalByCost = costs.map((bps) =>
    scoreAt(study, hold(equalWeights), bps),
  );
  const cashByCost = costs.map((bps) => scoreAt(study, hold({}), bps));
  if (cashByCost.some((c) => c.score !== 0 || c.net !== 0 || c.drawdown !== 0))
    throw new Error('Cash moved');
  return { equalByCost, cashByCost };
}

/** What the rounds cost and which requests failed, from the saved batches. */
function generationSummary(batches: DesignBatch[]) {
  const costUsd = batches
    .flatMap((b) => [...b.entries, ...b.failures])
    .reduce((sum, a) => sum + (a.cost ?? 0), 0);
  return {
    protocol: batches[0].protocol,
    from: batches.map((b) => b.startedAt).sort()[0],
    to: batches.map((b) => b.createdAt).sort()[batches.length - 1],
    /** Known charges only; a request that timed out reports none. */
    costUsd: Math.round(costUsd * 10000) / 10000,
    failures: batches.flatMap((b, i) =>
      b.failures.map((f) => ({ round: i + 1, id: f.id, reason: f.reason })),
    ),
  };
}

function modelRows(
  study: Study,
  sandbox: StrategySandbox,
  batches: DesignBatch[],
  equalByCost: ReturnType<typeof baselines>['equalByCost'],
) {
  const attemptsByModel = BLIND_MODELS.map((id) => {
    const seen = new Set<string>();
    return batches.map((b, i) => attempt(study, sandbox, b, i + 1, id, seen));
  });
  // Ranks compare models at one fee rate, so each rate gets its own bands.
  const summariesByCost = costs.map((_, ci) =>
    withRankBands(
      BLIND_MODELS.map((id, mi) =>
        summarizeModel(
          attemptsByModel[mi].flatMap((a) =>
            'byCost' in a ? [a.byCost[ci]] : [],
          ),
          equalByCost[ci].results,
          batches.length,
          seedFromId(id),
        ),
      ),
    ),
  );
  return BLIND_MODELS.map((id, mi) => {
    const byCost = summariesByCost.map((summaries) => summaries[mi]);
    return {
      id,
      ...byCost[defaultCost],
      net: byCost[defaultCost].medianNet,
      byCost,
      attempts: attemptsByModel[mi],
    };
  });
}

const headline = (r: WindowResult) => ({
  net: r.net,
  drawdown: r.drawdown,
  score: r.score,
});

/** Dates, regime and both baselines per window; the regime reads the default fee. */
function windowRows(
  study: Study,
  days: number[],
  { equalByCost, cashByCost }: ReturnType<typeof baselines>,
) {
  const date = (i: number) => new Date(days[i]).toISOString().slice(0, 10);
  return study.starts.map((start, i) => {
    const equal = equalByCost[defaultCost].results[i];
    const regime = classifyRegime(equal);
    return {
      index: i + 1,
      from: date(start),
      to: date(start + length - 1),
      dates: Array.from({ length }, (_, k) => date(start + k)),
      regime: regime.key,
      regimeLabel: regime.label,
      equalNet: equal.net,
      equalDrawdown: equal.drawdown,
      equalScore: equal.score,
      equalByCost: equalByCost.map((eq) => headline(eq.results[i])),
      cash: headline(cashByCost[defaultCost].results[i]),
    };
  });
}

export async function blindStudy({
  bars,
  days,
  symbols,
  evaluateDetailed,
  series,
}: {
  bars: Weights[];
  days: number[];
  symbols: string[];
  evaluateDetailed: Study['evaluateDetailed'];
  series: { id: string; hash: string }[];
}) {
  const batches = loadBatches();
  const starts = Array.from(
    { length: windowCount },
    (_, i) => bars.length - (windowCount - i) * length,
  );
  if (starts[0] < 59) throw new Error('Insufficient warmup');
  const study: Study = { bars, symbols, starts, evaluateDetailed };
  const base = baselines(study);
  const { equalByCost, cashByCost } = base;
  const windows = windowRows(study, days, base);

  const sandbox = await StrategySandbox.create();
  try {
    const rows = modelRows(study, sandbox, batches, equalByCost);
    const report = {
      batches: batches.length,
      sessionsPerWindow: length,
      totalBacktests:
        rows.reduce((sum, r) => sum + r.validCount, 0) * windows.length,
      symbols,
      windows,
      series,
      brief: batches[0].brief,
      briefHash: digest(batches[0].brief),
      generation: generationSummary(batches),
      assumedCostBps: [...costs],
      bps: costs[defaultCost],
      defaultCostIndex: defaultCost,
      capitalUsd: 10000,
      equal: equalByCost[defaultCost],
      equalByCost,
      cash: cashByCost[defaultCost],
      cashByCost,
      rows,
    };
    writeFileSync(
      `.cache/bench/${prefix}report.json`,
      JSON.stringify(report, null, 2) + '\n',
    );
    writeFileSync(
      '../app/content/bench/blind.json',
      JSON.stringify(report) + '\n',
    );
  } finally {
    sandbox.dispose();
  }
}

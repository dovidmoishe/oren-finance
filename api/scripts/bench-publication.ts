import { StrategyError } from '../src/strategies/contract';
import { rawToUiNumber } from '../src/common/amount';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import {
  candidates,
  challenger,
} from '../src/strategies/bench-replay/challengers';
import { StrategySandbox } from '../src/strategies/sandbox';
import { MARKET_SWITCH } from '../src/strategies/builtin';
import { extractCode } from '../src/strategies/bench/scenarios/grading';
import { strategyBench } from '../src/strategies/bench/scenarios/strategy-bench';
import { digest } from '../src/strategies/bench/trial';
import { PointInTime } from '../src/strategies/bench/portfolios/point-in-time';
import { syntheticDataset } from '../src/strategies/bench/portfolios/synthetic';
import {
  buildSchedule,
  orenRulesArm,
  buyAndHoldArm,
  equalWeightArm,
  cashArm,
} from '../src/strategies/bench/portfolios/arms';
import { datasetHash } from '../src/strategies/bench/portfolios/dataset';
import { runPortfolio } from '../src/strategies/bench/portfolios/portfolio';
import {
  COST_SCENARIOS,
  EXECUTION_RULES,
  PROTOCOL,
  PROTOCOL_HASH,
} from '../src/strategies/bench/portfolios/protocol';
import {
  equityCurve,
  summarizeRun,
} from '../src/strategies/bench/portfolios/summary';

const record = z.object({
  requested: z.string(),
  suite: z.string(),
  task: z.string(),
  attempt: z.number(),
  ms: z.number(),
  pass: z.boolean(),
  critical: z.boolean(),
  error: z.string().nullable(),
  served: z.string().nullable(),
  usage: z.object({ costUsd: z.number().nullable() }).nullable(),
});
const manifestSchema = z.object({
  createdAt: z.string(),
  models: z.array(
    z.object({
      gatewayModel: z.string(),
      provider: z.string(),
      gateway: z.string(),
    }),
  ),
  protocol: z.object({
    version: z.literal('oren-panel-1'),
    maxOutputTokens: z.number(),
    timeoutMs: z.number(),
    attempts: z.literal(5),
  }),
});
async function publish(dir: string, target: string) {
  // Only frozen, complete trials that regrade successfully may enter the public snapshot.
  execFileSync(
    process.execPath,
    [
      '--import',
      'tsx',
      'src/strategies/bench/bench.cli.ts',
      '--verify-panel',
      dir,
    ],
    { stdio: 'inherit' },
  );
  const read = (file: string) => readFileSync(join(dir, file), 'utf8');
  const { manifest, fingerprint } = z
    .object({ manifest: z.unknown(), fingerprint: z.string() })
    .parse(JSON.parse(read('manifest.json')));
  if (digest(JSON.stringify(manifest)) !== fingerprint)
    throw new Error('Manifest drift');
  const meta = manifestSchema.parse(manifest);
  const lines = read('trials.jsonl')
    .trim()
    .split('\n')
    .map((l): unknown => JSON.parse(l));
  const trials = lines.map((x) => record.parse(x));
  if (trials.length !== meta.models.length * 7 * meta.protocol.attempts)
    throw new Error('Incomplete public study');
  const codes = candidates(
    lines,
    fingerprint,
    meta.models.map((m) => m.gatewayModel),
  );
  const sandbox = await StrategySandbox.create();
  try {
    const strategy = strategyBench(sandbox).find(
      (s) => s.id === 'strategy.capped_momentum',
    );
    if (!strategy) throw new Error('Missing strategy');
    const ds = syntheticDataset();
    const view = new PointInTime(ds);
    const arms = [
      orenRulesArm(sandbox.load(MARKET_SWITCH), ds.index),
      buyAndHoldArm(ds.index),
      equalWeightArm,
      cashArm,
    ];
    for (const row of codes) {
      if (!row.pass || row.error || row.critical) continue;
      if (!row.answer || !strategy.grade(row.answer).pass)
        throw new Error('Bad answer');
      arms.push(
        challenger(
          sandbox.load(extractCode(row.answer)),
          row.requested + '/' + row.attempt,
        ),
      );
    }
    const excluded: { id: string; reason: string }[] = [];
    const curves = arms.flatMap((arm, i) => {
      try {
        const schedule = buildSchedule(arm, view, ds.windows.holdout);
        const runs = COST_SCENARIOS.map((cost) => {
          const run = runPortfolio(
            ds,
            ds.windows.holdout,
            schedule,
            cost,
            EXECUTION_RULES,
            BigInt(PROTOCOL.capitalUsdcRaw),
          );
          const summary = summarizeRun(arm.id, 'holdout', run);
          if (!summary.reconciled.cash || !summary.reconciled.shares)
            throw new Error('Unreconciled ledger');
          return {
            summary: {
              ...summary,
              costUsd: rawToUiNumber(summary.costUsdcRaw, 6),
            },
            points: equityCurve(run).map((p) => p.equity),
          };
        });
        return [{ id: arm.id, runs }];
      } catch (error) {
        if (i < 4 || !(error instanceof StrategyError)) throw error;
        excluded.push({ id: arm.id, reason: error.code });
        return [];
      }
    });
    const dates = ds.sessions.filter(
      (d) => d >= ds.windows.holdout.from && d <= ds.windows.holdout.to,
    );
    if (
      new Set(
        curves
          .slice(4)
          .map((c) => c.runs.map((r) => r.summary.ledgerSha256).join('/')),
      ).size !== 1
    )
      throw new Error('No common ledger');
    writeFileSync(
      target,
      JSON.stringify({
        fingerprint,
        ...meta,
        trials,
        dates,
        dataset: datasetHash(ds),
        simulator: PROTOCOL_HASH,
        excluded,
        implementations: curves.slice(4).map((c) => c.id),
        curves: curves
          .slice(0, 5)
          .map((c, i) => ({ ...c, id: i === 4 ? 'momentum' : c.id })),
      }) + '\n',
    );
  } finally {
    sandbox.dispose();
  }
}
void publish(process.argv[2], process.argv[3]);

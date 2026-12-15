/**
 * Runs the built-in market switch through the strategy sandbox and through
 * the backtest engine's own `switchedTargets` on the same cached QQQ history,
 * and checks the two give the same trades and equity. Reads the Tiingo cache
 * written by `paper-market-backtest.ts --long-history`; makes no requests.
 *
 *   npx ts-node scripts/strategy-parity.ts [--file <tiingo cache json>]
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  metrics,
  sessionCandles,
  simulateWeights,
  switchedTargets,
  type BacktestAsset,
} from '../src/paper/backtest';
import { MARKET_SWITCH } from '../src/strategies/builtin';
import { replayViolations, strategyTargets } from '../src/strategies/engine';
import { StrategySandbox } from '../src/strategies/sandbox';

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};

async function main() {
  const file = arg(
    'file',
    join(
      __dirname,
      '../.cache/paper-backtest/tiingo-QQQ-1998-01-01-2026-11-28.json',
    ),
  );
  const bars = (JSON.parse(readFileSync(file, 'utf8')) as { value: never[] })
    .value;
  const qqq: BacktestAsset = {
    asset: 'QQQ',
    ticker: 'QQQ',
    roundTripBps: 10,
    ...sessionCandles(bars),
  };
  const from = Date.parse('2000-01-01T00:00:00Z');
  const to = +qqq.daily.at(-1)!.timestamp + 24 * 3600 * 1000;
  const sandbox = await StrategySandbox.create();
  const strategy = sandbox.load(MARKET_SWITCH);
  console.log(
    `strategy ${strategy.hash.slice(0, 12)}, QQQ ${bars.length} sessions`,
  );

  const cases = [
    { average_days: 200, check: 'monthly', min_breadth_pct: 0 },
    { average_days: 200, check: 'daily', min_breadth_pct: 0 },
    { average_days: 50, check: 'daily', min_breadth_pct: 50 },
  ] as const;
  let failed = false;
  for (const p of cases) {
    const reference = simulateWeights([qqq], {
      from,
      to,
      index: qqq.daily,
      schedule: 'daily',
      targets: switchedTargets(
        {
          indexAverageDays: p.average_days,
          minBreadthPct: p.min_breadth_pct,
          check: p.check,
        },
        () => new Map([['QQQ', 1]]),
      ),
    });
    const contexts: Parameters<typeof replayViolations>[2] = [];
    const run = strategyTargets(strategy, { ...p }, ['QQQ']);
    const started = Date.now();
    const sandboxed = simulateWeights([qqq], {
      from,
      to,
      index: qqq.daily,
      schedule: 'daily',
      targets: (ctx) => {
        const out = run.targets(ctx);
        contexts.push({
          ctx: {
            at: ctx.at,
            closes: Object.fromEntries(ctx.closes),
            indexCloses: ctx.indexCloses,
            breadthPct: ctx.breadthPct,
          },
          decision: run.decisions.at(-1)!,
        });
        return out;
      },
    });
    const ms = Date.now() - started;
    const same =
      JSON.stringify(reference.equity) === JSON.stringify(sandboxed.equity) &&
      reference.fills === sandboxed.fills;
    const replay = replayViolations(strategy, run.params, contexts);
    const m = metrics(sandboxed.equity);
    failed ||= !same || replay.length > 0;
    console.log(
      [
        `${p.average_days}-day ${p.check}${p.min_breadth_pct ? ` + ${p.min_breadth_pct}% breadth` : ''}`,
        same ? 'identical' : 'DIFFERENT',
        `${run.decisions.length} decisions in ${ms} ms (${((ms * 1000) / run.decisions.length).toFixed(0)} µs each)`,
        `fills ${sandboxed.fills}`,
        `${m.cagrPct.toFixed(1)}%/yr, worst drop ${m.maxDrawdownPct.toFixed(1)}%`,
        `replay ${replay.length ? `${replay.length} mismatches` : 'exact'}`,
      ].join(' · '),
    );
  }
  const last = strategyTargets(strategy, {}, ['QQQ']);
  console.log('\nlatest decision checks:');
  simulateWeights([qqq], {
    from: to - 40 * 24 * 3600 * 1000,
    to,
    index: qqq.daily,
    schedule: 'daily',
    targets: last.targets,
  });
  const d = last.decisions.at(-1)!;
  console.log(new Date(d.at).toISOString(), JSON.stringify(d.targets));
  for (const c of d.checks)
    console.log(
      `  ${c.pass ? 'pass' : 'fail'}  ${c.label}${c.value !== null ? `: ${c.value.toFixed(2)} vs ${c.threshold?.toFixed(2)}` : ''}`,
    );
  sandbox.dispose();
  process.exit(failed ? 1 : 0);
}

void main();

import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { StrategySandbox } from '../src/strategies/sandbox';
import {
  StrategyError,
  type Check,
  type StrategyState,
} from '../src/strategies/contract';
import { isNyseTradingDay } from '../src/paper/market-data';
import {
  BENCH_FEES as costs,
  replay,
  type Weights,
} from '../src/strategies/historical/portfolio';
import { extractStrategyMeta } from '../src/strategies/historical/blind';
import season from '../src/strategies/arena/season.json';
import { blindStudy, type DetailedEvaluation } from './bench-blind';

const symbols = ['QQQ', 'SPY', 'GLD', 'NVDA', 'AAPL', 'TSLA', 'AMZN', 'MSFT'];
const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const read = (name: string) =>
  readFileSync('.cache/bench/' + name + '.json', 'utf8');
const bar = z.object({
  session: z.number().int(),
  close: z.number().positive(),
});

const blind = process.argv.includes('--blind');
const annual = blind || process.argv.includes('--year');
const series = symbols.map((s) => {
  const raw = read('year/' + s);
  const { bars, id } = z
    .object({ bars: z.array(bar), id: z.string() })
    .parse(JSON.parse(raw));
  return {
    id,
    hash: hash(raw),
    prices: new Map(bars.map((b) => [b.session, b.close])),
  };
});
const days: number[] = [];
for (
  let d = Date.parse('2025-09-29');
  d < Date.parse(annual ? '2026-12-12' : '2026-11-01');
  d += 86400000
) {
  if (isNyseTradingDay(d)) days.push(d);
}
const bars = days.map((d) =>
  Object.fromEntries(
    symbols.map((t, j) => {
      const price = series[j].prices.get(d);
      if (!price)
        throw new Error(
          'Missing session ' + t + ' ' + new Date(d).toISOString(),
        );
      return [t, price];
    }),
  ),
);
const first = days.findIndex(
  (d) => d >= Date.parse(annual ? '2025-12-12' : '2026-01-01'),
);
const warmup = Math.max(0, 59 - first);
const marks = bars.slice(first);
const dates = days
  .slice(first)
  .map((d) => new Date(d).toISOString().slice(0, 10));
const run = (targets: Weights[]) =>
  costs.map((bps) => replay(marks, targets, bps));

function evaluateDetailed(
  sandbox: StrategySandbox,
  source: string,
  start = first,
  length = marks.length,
): DetailedEvaluation {
  // The designs are frozen. Pass the author's constants through unchanged
  // inside QuickJS, without exposing tunable schema fields.
  const strategy = sandbox.load(`const params = {};
  function evaluate(ctx, unused, state){
    return (function(){
      ${source}
      return evaluate(ctx,params,state);
    })();
  }`);
  let state: StrategyState = null;
  const targets: Weights[] = [];
  const checks: Check[][] = [];
  for (let i = 0; i < length; i++) {
    if (i + start < 59) {
      targets.push({});
      checks.push([]);
      continue;
    }
    const history = bars.slice(i + start - 59, i + start + 1);
    const closes = Object.fromEntries(
      symbols.map((t) => [t, history.map((row) => row[t])]),
    );
    const out = strategy.evaluate(
      {
        at: days[start + i] + 86400000,
        closes,
        indexCloses: closes.QQQ,
        breadthPct: null,
      },
      {},
      state,
    );
    if (Object.values(out.targets).some((w) => w > 0.5 + 1e-9))
      throw new Error('position cap');
    state = out.state;
    targets.push(out.targets);
    checks.push(out.checks);
  }
  return { targets, checks };
}

function compactChecks(checks: Check[][]) {
  const snapshots: {
    d: number;
    c: [string, boolean, number | null, number | null][];
  }[] = [];
  let prevKey = '';
  for (let d = 0; d < checks.length; d++) {
    const list = checks[d];
    if (!list.length) continue;
    const key = list.map((c) => `${c.id}:${c.pass ? 1 : 0}`).join('|');
    if (key !== prevKey || d === checks.length - 1) {
      snapshots.push({
        d,
        c: list.map((c) => [
          c.label,
          c.pass,
          c.value == null ? null : Math.round(c.value * 10000) / 10000,
          c.threshold == null ? null : Math.round(c.threshold * 10000) / 10000,
        ]),
      });
      prevKey = key;
    }
  }
  return snapshots;
}

const design = z.object({
  brief: z.string(),
  createdAt: z.string(),
  entries: z.array(
    z.object({ id: z.string(), source: z.string(), served: z.string() }),
  ),
});

function loadDesigns() {
  const batches = process.argv
    .slice(2)
    .filter((n) => n !== '--year')
    .map((name) => design.parse(JSON.parse(read(name))));
  if (!batches.length || batches.some((b) => b.brief !== batches[0].brief))
    throw new Error('Unmatched brief');
  const entries = batches.flatMap((b) => b.entries);
  if (
    entries.some((e) =>
      e.id === 'gemini-4-neon'
        ? e.served !== e.id
        : !season.entries.some((m) => m.id === e.id),
    )
  )
    throw new Error('Unregistered model');
  if (new Set(entries.map((e) => e.id)).size !== entries.length)
    throw new Error('Duplicate entry');
  return {
    brief: batches[0].brief,
    createdAt: batches
      .map((b) => b.createdAt)
      .sort()
      .at(-1),
    entries,
  };
}

async function main() {
  const input = loadDesigns();
  const sandbox = await StrategySandbox.create();
  const entries = [];
  const excluded = season.entries
    .filter((m) => !input.entries.some((e) => e.id === m.id))
    .map(({ id }) => ({ id, reason: 'no_complete_response' }));
  try {
    for (const { id, source } of input.entries) {
      try {
        const firstPass = evaluateDetailed(sandbox, source);
        const secondPass = evaluateDetailed(sandbox, source);
        if (
          JSON.stringify(firstPass.targets) !==
          JSON.stringify(secondPass.targets)
        )
          throw new Error('inconsistent');
        const runs = run(firstPass.targets);
        const { title, summary } = extractStrategyMeta(source);
        entries.push({
          id,
          title,
          summary,
          code: source,
          checks: compactChecks(firstPass.checks),
          hash: hash(source),
          runs,
        });
        process.stdout.write(
          id + ' ' + runs[0].at(-1)?.slice(0, 3).join(' ') + '\n',
        );
      } catch (e) {
        if (
          !(e instanceof StrategyError) &&
          !(
            e instanceof Error &&
            ['position cap', 'inconsistent'].includes(e.message)
          )
        )
          throw e;
        const reason =
          e instanceof StrategyError
            ? e.message.includes('weights sum above 1')
              ? 'overallocated'
              : e.code
            : e.message;
        process.stderr.write(
          id + ' ' + reason + ' ' + e.message.slice(0, 110) + '\n',
        );
        excluded.push({ id, reason });
      }
    }
    if (entries.length < 2) throw new Error('No pair');
    const equal = run(
      marks.map((_, i) =>
        i < warmup
          ? {}
          : Object.fromEntries(symbols.map((t) => [t, 1 / symbols.length])),
      ),
    );
    const result = {
      brief: input.brief,
      createdAt: input.createdAt,
      symbols,
      dates,
      series: series.map(({ id, hash }) => ({ id, hash })),
      entries,
      excluded,
      equal,
      assumedCostBps: costs,
      destinationFeeBps: 0,
      firstDecision: dates[warmup],
      warmupSessions: 60,
      fillDelaySessions: 1,
      capitalUsd: 10000,
      source: 'CoinGecko xStocks, midnight UTC following each US session',
      columns: [
        'equityUsd',
        'cumulativeFeesUsd',
        'cumulativeFills',
        'drawdownBps',
        ...symbols.map((s) => s + 'Bps'),
      ],
    };
    writeFileSync(
      annual
        ? '../app/content/bench/year.json'
        : '../app/content/bench/history.json',
      JSON.stringify(result) + '\n',
    );
  } finally {
    sandbox.dispose();
  }
}
if (blind)
  void blindStudy({
    bars,
    days,
    symbols,
    evaluateDetailed,
    series: series.map(({ id, hash }) => ({ id, hash })),
  });
else void main();

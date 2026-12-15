/**
 * Runs the strategy gates on a source file (or a built-in) against cached
 * daily history, prints the report and optionally writes it as JSON.
 *
 *   npx ts-node --transpile-only scripts/strategy-gates.ts \
 *     --source my-strategy.js --assets QQQ,TLT [--from 2000-01-01] \
 *     [--sweep-from 2015-01-01] [--variants 1] [--out report.json]
 *   npx ts-node --transpile-only scripts/strategy-gates.ts --builtin market-switch
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { BUILTINS } from '../src/strategies/builtin';
import { runGates } from '../src/strategies/gates';
import { formatReport } from '../src/strategies/report';
import { StrategySandbox } from '../src/strategies/sandbox';
import { loadStrategyData } from './strategy-data';

const arg = (name: string, fallback?: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};

async function main() {
  const builtin = arg('builtin');
  const file = arg('source');
  if (!builtin === !file)
    throw new Error('Pass --source <file> or --builtin <name>');
  const source = builtin
    ? BUILTINS[builtin]?.source
    : readFileSync(file!, 'utf8');
  if (!source)
    throw new Error(
      `Unknown built-in ${builtin}: ${Object.keys(BUILTINS).join(', ')}`,
    );
  const tickers = arg(
    'assets',
    builtin ? BUILTINS[builtin].assets.join(',') : 'QQQ',
  )!
    .split(',')
    .map((t) => t.trim().toUpperCase())
    .filter(Boolean);
  const data = loadStrategyData(tickers);
  const from = Date.parse(arg('from', '2000-01-01')!);
  const to = data.lastAt + 24 * 3600 * 1000;
  const sweepFrom = arg('sweep-from');
  const started = Date.now();
  const sandbox = await StrategySandbox.create();
  const report = await runGates(sandbox, source, data, {
    from,
    to,
    variantsTried: Number(arg('variants', '1')),
    sweep: sweepFrom ? { from: Date.parse(sweepFrom), to } : undefined,
  });
  sandbox.dispose();
  console.log(formatReport(report));
  console.log(`\n${((Date.now() - started) / 1000).toFixed(1)} s`);
  const out = arg('out');
  if (out) writeFileSync(out, JSON.stringify(report, null, 2));
  process.exit(report.passed ? 0 : 1);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(2);
});

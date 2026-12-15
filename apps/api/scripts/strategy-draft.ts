/**
 * The agent's strategy tool from the command line: a model writes a strategy
 * from a thesis, Oren runs the gates and feeds failures back until it passes.
 * With several models and theses it is the model-creation benchmark.
 *
 *   STRATEGY_MODEL_API_KEY=... npx ts-node --transpile-only scripts/strategy-draft.ts \
 *     --thesis "Hold the strongest of these ETFs each month, cash in a crash" \
 *     --assets QQQ,SPY,XLE,XLV [--model gpt-5.5] [--base-url https://...] \
 *     [--attempts 4] [--out draft.json]
 *
 *   ... --theses theses.json --models a,b,c --out bench.json
 *     theses.json: [{ "thesis": "...", "assets": ["QQQ", "TSLA"] }, ...]
 *
 * The key comes from STRATEGY_MODEL_API_KEY (or OPENAI_API_KEY) in the
 * environment or apps/api/.env, and is never printed or written.
 */
import { config } from 'dotenv';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { draftStrategy, type DraftResult } from '../src/strategies/author';
import { runGates } from '../src/strategies/gates';
import { chatCompletionsModel } from '../src/strategies/models';
import { formatReport } from '../src/strategies/report';
import { StrategySandbox } from '../src/strategies/sandbox';
import { cachedTickers, loadStrategyData } from './strategy-data';

config({ path: join(__dirname, '../.env'), quiet: true });

const arg = (name: string, fallback?: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};

async function main() {
  const apiKey =
    process.env.STRATEGY_MODEL_API_KEY ?? process.env.OPENAI_API_KEY ?? '';
  if (!apiKey)
    throw new Error('Set STRATEGY_MODEL_API_KEY (or OPENAI_API_KEY)');
  const baseURL = arg('base-url', process.env.STRATEGY_MODEL_BASE_URL);
  const models = (
    arg('models') ?? arg('model', process.env.STRATEGY_MODEL ?? 'gpt-5.5')!
  )
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
  const thesesFile = arg('theses');
  const theses: { thesis: string; assets: string[] }[] = thesesFile
    ? (JSON.parse(readFileSync(thesesFile, 'utf8')) as {
        thesis: string;
        assets: string[];
      }[])
    : [
        {
          thesis: arg('thesis') ?? '',
          assets: arg('assets', 'QQQ')!.split(','),
        },
      ];
  if (theses.some((t) => !t.thesis.trim()))
    throw new Error('Pass --thesis "..." or --theses file.json');
  const available = new Set(cachedTickers());
  for (const t of theses)
    for (const a of t.assets)
      if (!available.has(a.toUpperCase()))
        throw new Error(
          `No cached history for ${a}. Cached: ${[...available].join(', ')}`,
        );

  const sandbox = await StrategySandbox.create();
  const results: DraftResult[] = [];
  for (const t of theses) {
    const data = loadStrategyData(t.assets.map((a) => a.toUpperCase()));
    const to = data.lastAt + 24 * 3600 * 1000;
    // The sweep runs on the last ten years to keep each attempt near a minute; the full backtest still starts in 2000.
    const gates = (source: string, variantsTried: number) =>
      runGates(sandbox, source, data, {
        from: Date.parse('2000-01-01'),
        to,
        variantsTried,
        sweep: { from: to - 10 * 365.25 * 24 * 3600 * 1000, to },
      });
    for (const id of models) {
      const model = chatCompletionsModel({ model: id, apiKey, baseURL });
      console.log(
        `\n=== ${id} · ${t.thesis.slice(0, 80)} · ${t.assets.join(', ')}`,
      );
      const r = await draftStrategy(model, sandbox, gates, {
        thesis: t.thesis,
        assets: t.assets,
        roundTripBps: Object.fromEntries(
          data.assets.map((x) => [x.asset, x.roundTripBps]),
        ),
        maxAttempts: Number(arg('attempts', '4')),
      });
      results.push(r);
      for (const a of r.attempts)
        console.log(
          `  attempt ${a.attempt}: ${a.failure ? `${a.failure.stage} failed: ${a.failure.message.slice(0, 300)}` : 'passed'} (${(a.ms / 1000).toFixed(0)} s, ${a.outputTokens ?? '?'} output tokens)`,
        );
      if (r.refusal) console.log(`  declined: ${r.refusal}`);
      if (r.ok) {
        console.log(`  ${r.name}: ${r.summary}\n`);
        console.log(formatReport(r.report!));
      }
    }
  }
  sandbox.dispose();

  if (results.length > 1) {
    console.log(
      '\nModel            passed  first try  avg attempts  declined  output tokens',
    );
    for (const id of models) {
      const rs = results.filter((r) => r.model === id);
      const passed = rs.filter((r) => r.ok);
      const tokens = rs
        .flatMap((r) => r.attempts)
        .reduce((s, a) => s + (a.outputTokens ?? 0), 0);
      console.log(
        `${id.padEnd(16)} ${`${passed.length}/${rs.length}`.padStart(6)}  ${String(rs.filter((r) => r.ok && r.attempts.length === 1).length).padStart(9)}  ${(passed.reduce((s, r) => s + r.attempts.length, 0) / Math.max(1, passed.length)).toFixed(1).padStart(12)}  ${String(rs.filter((r) => r.refusal).length).padStart(8)}  ${String(tokens).padStart(13)}`,
      );
    }
  }
  const out = arg('out');
  if (out)
    writeFileSync(
      out,
      JSON.stringify(results.length === 1 ? results[0] : results, null, 2),
    );
  process.exit(results.every((r) => r.ok || r.refusal) ? 0 : 1);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(2);
});

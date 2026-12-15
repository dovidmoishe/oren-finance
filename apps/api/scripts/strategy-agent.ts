/**
 * The strategy author on Oren's agent loop, through Cencori: a model writes a
 * strategy from a thesis, tests it against the gates with a tool as often as
 * the run's limits allow, and submits one that passed. With several models
 * and theses it is the model-creation benchmark.
 *
 *   npx ts-node --transpile-only scripts/strategy-agent.ts \
 *     --thesis "Hold the strongest of these ETFs each month, cash in a crash" \
 *     --assets QQQ,SPY,XLE,XLV [--models gpt-5.5,claude-opus-5-5] \
 *     [--max-cost 2] [--max-turns 12] [--out runs.jsonl]
 *
 *   ... --theses theses.json   ([{ "thesis": "...", "assets": ["QQQ"], "expect": "strategy" }, ...])
 *
 * The key comes from CENCORI_API_KEY in the environment or apps/api/.env and is
 * never printed or written. `--out` keeps every turn as JSON lines, in full.
 * `--export dir` writes each strategy as a readable .js file.
 * `--save` (with POSTGRES_URL and STRATEGY_DATA_KEYS) records each agent run
 * in agent_runs, as usage and timing without the transcript, and saves each
 * passing strategy as a sealed, gated version owned by `--owner` (default
 * `bench`), ready for a paper run.
 */
import { config } from 'dotenv';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { join } from 'node:path';
import {
  cencori,
  fetchCencoriPrices,
  JsonlRunSink,
  PostgresRunSink,
  type AgentEvent,
  type AgentResult,
  type RunSink,
} from '../src/agent-loop';
import * as schema from '../src/database/schema';
import { StrategyVersionStore } from '../src/strategies/strategy-versions.store';
import { StrategyOwnerKeyRepository } from '../src/strategies/secrets/owner-keys.repository';
import { StrategySecrets } from '../src/strategies/secrets';
import { scriptStrategyKeyring } from '../src/strategies/secrets/script-keyring';
import { authorAudit } from '../src/strategies/author-audit';
import {
  authorAndSave,
  runStrategyAgent,
  type StrategyAgentOutput,
} from '../src/strategies/author-agent';
import { runGates } from '../src/strategies/gates';
import { formatReport } from '../src/strategies/report';
import { StrategySandbox } from '../src/strategies/sandbox';
import { cachedTickers, loadStrategyData } from './strategy-data';

config({ path: join(__dirname, '../.env'), quiet: true });

const arg = (name: string, fallback?: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};

/** `expect` marks theses a good author writes (`strategy`) or declines (`cannot`). */
type Thesis = {
  thesis: string;
  assets: string[];
  expect?: 'strategy' | 'cannot';
};
type Run = AgentResult<StrategyAgentOutput> & {
  thesis: string;
  expect?: Thesis['expect'];
};

async function main() {
  const apiKey = process.env.CENCORI_API_KEY ?? '';
  if (!apiKey) throw new Error('Set CENCORI_API_KEY in apps/api/.env');
  const models = (arg('models') ?? arg('model', 'gpt-5.5')!)
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
  const thesesFile = arg('theses');
  const theses: Thesis[] = thesesFile
    ? (JSON.parse(readFileSync(thesesFile, 'utf8')) as Thesis[])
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

  const prices = await fetchCencoriPrices();
  const unpriced = models.filter((m) => !prices[m]);
  if (unpriced.length)
    throw new Error(`Not in Cencori's catalog: ${unpriced.join(', ')}`);
  const factory = cencori({
    prices,
    apiKey,
    baseURL: process.env.CENCORI_BASE_URL,
    tags: ['oren-strategy-bench'],
  });
  const out = arg('out');
  const sandbox = await StrategySandbox.create();
  const save = process.argv.includes('--save');
  if (save && !process.env.POSTGRES_URL)
    throw new Error('--save needs POSTGRES_URL');
  const client = save
    ? postgres(process.env.POSTGRES_URL!, { max: 2, onnotice: () => {} })
    : null;
  const db = client ? drizzle(client, { schema }) : null;
  // Saved strategies are sealed like the API seals them, with the same keys.
  // Saving requires STRATEGY_DATA_KEYS: the development key must never seal
  // rows in a shared database.
  const store = db
    ? new StrategyVersionStore(
        db,
        sandbox,
        new StrategySecrets(new StrategyOwnerKeyRepository(db), {
          STRATEGY_KEYRING: scriptStrategyKeyring(process.env),
          STRATEGY_SECRETS_REQUIRE_SEALED: false,
        }),
      )
    : null;
  // The file is the benchmark transcript and keeps every turn. The saved
  // strategy is sealed, so its run history in Postgres keeps no transcript.
  const sinks: RunSink[] = [
    ...(out ? [new JsonlRunSink(out)] : []),
    ...(db ? [authorAudit(new PostgresRunSink(db))] : []),
  ];
  const sink: RunSink | undefined = sinks.length
    ? {
        start: async (...a) => {
          for (const k of sinks) await k.start(...a);
        },
        turn: async (...a) => {
          for (const k of sinks) await k.turn(...a);
        },
        finish: async (...a) => {
          for (const k of sinks) await k.finish(...a);
        },
      }
    : undefined;
  const exportDir = arg('export');
  const owner = arg('owner', 'bench')!;
  const runs: Run[] = [];
  for (const t of theses) {
    const data = loadStrategyData(t.assets.map((a) => a.toUpperCase()));
    const to = data.lastAt + 24 * 3600 * 1000;
    const gates = (source: string, variantsTried: number) =>
      runGates(sandbox, source, data, {
        from: Date.parse('2000-01-01'),
        to,
        variantsTried,
        sweep: { from: to - 10 * 365.25 * 24 * 3600 * 1000, to },
      });
    for (const id of models) {
      console.log(
        `\n=== ${id} · ${t.thesis.slice(0, 80)} · ${t.assets.join(', ')}`,
      );
      const request = {
        thesis: t.thesis,
        assets: t.assets,
        roundTripBps: Object.fromEntries(
          data.assets.map((a) => [a.asset, a.roundTripBps]),
        ),
        limits: {
          maxCostUsd: Number(arg('max-cost', '2')),
          maxTurns: Number(arg('max-turns', '12')),
        },
        onEvent: (e: AgentEvent) => {
          if (e.type === 'tool_end')
            console.log(
              `  ${e.call.name}: ${e.isError ? e.content.split('\n').slice(0, 3).join(' ').slice(0, 300) : 'ok'} (${(e.ms / 1000).toFixed(0)} s)`,
            );
          else if (e.type === 'retry')
            console.log(`  retry ${e.attempt} in ${e.waitMs} ms: ${e.why}`);
          else if (e.type === 'note') console.log(`  [oren] ${e.text}`);
        },
      };
      let savedId: string | null = null;
      let r: AgentResult<StrategyAgentOutput>;
      if (store && sink) {
        const done = await authorAndSave(
          { model: factory(id), sandbox, gates, store, sink },
          { ...request, ownerId: owner },
        );
        r = done.run;
        savedId = done.saved?.version.id ?? null;
      } else
        r = await runStrategyAgent(factory(id), sandbox, gates, {
          ...request,
          sink,
        });
      if (exportDir) {
        const dir = join(exportDir, id);
        mkdirSync(dir, { recursive: true });
        const n = String(theses.indexOf(t) + 1).padStart(2, '0');
        const o = r.output;
        if (o?.kind === 'strategy') {
          const slug = o.name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '');
          const head = [
            `// ${o.name}  ·  written by ${id}  ·  ${o.report.hash.slice(0, 12)}${savedId ? `  ·  version ${savedId}` : ''}`,
            `// Thesis: ${t.thesis}`,
            `// Assets: ${t.assets.join(', ')}`,
            `// Summary: ${o.summary}`,
            ...(o.changes.length
              ? o.changes.map((c) => `// Changed: ${c}`)
              : ['// Changed: nothing, it does what was asked']),
            `// Params: ${o.card.params.map((p) => `${p.name}=${p.value} (${p.allowed})`).join('; ')}`,
            `// Gates: passed on draft ${o.report.variantsTried}; ${o.report.fills} fills since 2000`,
          ];
          writeFileSync(
            join(dir, `${n}-${slug}.js`),
            head.join('\n') + '\n\n' + o.source,
          );
        } else
          writeFileSync(
            join(dir, `${n}-${o ? 'declined' : 'stopped'}.txt`),
            `Thesis: ${t.thesis}\n${o ? `Declined: ${o.reason}` : `Stopped: ${r.stopReason} ${r.error ?? ''}`}\n`,
          );
      }
      runs.push({ ...r, thesis: t.thesis, expect: t.expect });
      const cost =
        r.usage.costUsd === null ? '?' : `$${r.usage.costUsd.toFixed(4)}`;
      console.log(
        `  ${r.stopReason}${r.error ? `: ${r.error}` : ''} · ${r.turns.length} turns · ${r.toolCalls} tool calls · ${r.usage.inputTokens}/${r.usage.outputTokens} tokens · ${cost}`,
      );
      if (r.output?.kind === 'strategy') {
        console.log(`  ${r.output.name}: ${r.output.summary}`);
        for (const c of r.output.changes) console.log(`  changed: ${c}`);
        if (savedId) console.log(`  saved as gated version ${savedId}`);
        console.log('');
        console.log(formatReport(r.output.report));
      } else if (r.output?.kind === 'cannot')
        console.log(`  declined: ${r.output.reason}`);
    }
  }
  sandbox.dispose();
  await client?.end();

  console.log(
    '\nModel                     passed  first try  avg variants  declined  stopped  right call  cost',
  );
  for (const id of models) {
    const rs = runs.filter((r) => r.model === `cencori/${id}`);
    const passed = rs.filter((r) => r.output?.kind === 'strategy');
    const variants = passed.map(
      (r) =>
        (r.output as Extract<StrategyAgentOutput, { kind: 'strategy' }>).report
          .variantsTried,
    );
    const costs = rs.map((r) => r.usage.costUsd);
    console.log(
      [
        id.padEnd(24),
        `${passed.length}/${rs.length}`.padStart(7),
        String(variants.filter((v) => v === 1).length).padStart(10),
        (variants.reduce((s, v) => s + v, 0) / Math.max(1, variants.length))
          .toFixed(1)
          .padStart(13),
        String(rs.filter((r) => r.output?.kind === 'cannot').length).padStart(
          9,
        ),
        String(rs.filter((r) => !r.ok).length).padStart(8),
        (() => {
          const judged = rs.filter((r) => r.expect);
          const right = judged.filter((r) => r.output?.kind === r.expect);
          return `${right.length}/${judged.length}`;
        })().padStart(11),
        costs.some((c) => c === null)
          ? '?'
          : `$${costs.reduce<number>((s, c) => s + (c ?? 0), 0).toFixed(2)}`,
      ].join(' '),
    );
  }
  process.exit(runs.every((r) => r.ok) ? 0 : 1);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(2);
});

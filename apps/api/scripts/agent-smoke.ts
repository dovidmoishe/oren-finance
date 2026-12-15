/**
 * Smoke test for Oren's agent loop through Cencori. For each model: a plain
 * reply, then a tool round trip (two lookups, ideally in one turn, then a
 * submit tool). Checks that the model which answered is the one asked for,
 * that usage and cost come back, and that tool calls survive the gateway.
 *
 *   npx ts-node --transpile-only scripts/agent-smoke.ts \
 *     [--models gpt-5.5,claude-opus-5-5,gemini-3.1-pro-preview] [--no-stream] [--out smoke.jsonl]
 *
 * The key comes from CENCORI_API_KEY in the environment or apps/api/.env and is
 * never printed or written.
 */
import { config } from 'dotenv';
import { join } from 'node:path';
import { z } from 'zod';
import {
  cencori,
  fetchCencoriPrices,
  defineTool,
  JsonlRunSink,
  recordedRun,
  runAgent,
  type AgentResult,
} from '../src/agent-loop';

config({ path: join(__dirname, '../.env'), quiet: true });

const arg = (name: string, fallback?: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};

const CLOSES: Record<string, number> = { QQQ: 612.4, SPY: 688.15 };

const getClose = defineTool({
  name: 'get_close',
  description: 'Latest daily close for one ticker.',
  readOnly: true,
  input: z.object({ ticker: z.enum(['QQQ', 'SPY']).describe('The ticker.') }),
  run: ({ ticker }) => JSON.stringify({ ticker, close: CLOSES[ticker] }),
});

const submit = defineTool({
  name: 'submit_answer',
  description: 'Submit the final answer. Ends the task.',
  input: z.object({
    difference: z.number().describe('SPY close minus QQQ close.'),
  }),
  run: ({ difference }) => ({
    content: 'Received.',
    stop: true,
    output: { difference },
  }),
});

interface Row {
  model: string;
  plain: string;
  tools: string;
  parallel: string;
  served: string;
  tokens: string;
  cost: string;
  seconds: string;
}

async function main() {
  const apiKey = process.env.CENCORI_API_KEY ?? '';
  if (!apiKey) throw new Error('Set CENCORI_API_KEY in apps/api/.env');
  const models = (
    arg('models') ?? 'gpt-5.5,claude-opus-5-5,gemini-3.1-pro-preview'
  )
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
  const prices = await fetchCencoriPrices();
  const unpriced = models.filter((m) => !prices[m]);
  if (unpriced.length)
    throw new Error(`Not in Cencori's catalog: ${unpriced.join(', ')}`);
  const factory = cencori({
    prices,
    apiKey,
    baseURL: process.env.CENCORI_BASE_URL,
    stream: !process.argv.includes('--no-stream'),
    tags: ['oren-smoke'],
  });
  const out = arg('out');
  const sink = out ? new JsonlRunSink(out) : null;
  const run = (options: Parameters<typeof runAgent>[0]) =>
    sink ? recordedRun(sink, { kind: 'smoke' }, options) : runAgent(options);

  const rows: Row[] = [];
  let failures = 0;
  for (const id of models) {
    const model = factory(id);
    const t0 = Date.now();
    let streamed = 0;
    const plain = await run({
      model,
      system: 'You are a test endpoint.',
      prompt: 'Reply with exactly the word pong and nothing else.',
      limits: { maxTurns: 1, maxOutputTokens: 2000, maxCostUsd: 0.05 },
      onEvent: (e) => e.type === 'text' && streamed++,
    });
    const tools: AgentResult = await run({
      model,
      system: 'Use the tools. Do not guess prices.',
      prompt:
        'Look up the latest closes of QQQ and SPY (both at once if you can), then submit SPY minus QQQ.',
      tools: [getClose, submit],
      finishTools: ['submit_answer'],
      limits: {
        maxTurns: 5,
        maxToolCalls: 6,
        maxOutputTokens: 4000,
        maxCostUsd: 0.2,
      },
    });
    const plainOk = plain.ok && /^\W*pong\W*$/i.test(plain.text.trim());
    const diff = (tools.output as { difference?: number } | null)?.difference;
    const toolsOk =
      tools.ok && diff !== undefined && Math.abs(diff - 75.75) < 0.01;
    if (!plainOk || !toolsOk) failures++;
    const firstCalls = tools.turns[0]?.tools.length ?? 0;
    const served = [
      ...new Set(
        [...plain.turns, ...tools.turns].map((t) => t.servedModel ?? '?'),
      ),
    ];
    const usage = [plain.usage, tools.usage];
    const cost = usage.some((u) => u.costUsd === null)
      ? 'unknown'
      : `$${usage.reduce((s, u) => s + u.costUsd!, 0).toFixed(4)}`;
    rows.push({
      model: id,
      plain: plainOk
        ? `ok${streamed ? ` (${streamed} chunks)` : ''}`
        : `FAIL ${plain.stopReason}: ${plain.error ?? JSON.stringify(plain.text.slice(0, 60))}`,
      tools: toolsOk
        ? `ok in ${tools.turns.length} turns`
        : `FAIL ${tools.stopReason}: ${tools.error ?? `answer ${diff}`}`,
      parallel:
        firstCalls > 1
          ? `yes (${firstCalls})`
          : model.parallelToolCalls
            ? 'no'
            : 'off',
      served: served.join(', '),
      tokens: `${usage.reduce((s, u) => s + u.inputTokens, 0)}/${usage.reduce((s, u) => s + u.outputTokens, 0)}`,
      cost,
      seconds: ((Date.now() - t0) / 1000).toFixed(1),
    });
    console.log(
      `${id}: plain ${rows.at(-1)!.plain}; tools ${rows.at(-1)!.tools}`,
    );
  }
  console.log('');
  console.table(rows);
  process.exit(failures ? 1 : 0);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(2);
});

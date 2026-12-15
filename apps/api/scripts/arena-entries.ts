import { writeFileSync } from 'node:fs';
import { loadAppEnv } from '../src/config/env.schema';
import {
  cencori,
  fetchCencoriPrices,
  CENCORI_BASE_URL,
} from '../src/agent-loop/cencori';
import {
  openAICompatibleModel,
  sameModel,
} from '../src/agent-loop/openai-compatible';
import { BENCH_FEES } from '../src/strategies/historical/portfolio';
import { brief, rule } from '../src/strategies/arena/rules';
import { digest } from '../src/strategies/bench/trial';
async function generate() {
  const env = loadAppEnv();
  if (
    !env.CENCORI_API_KEY ||
    env.CENCORI_BASE_URL !== CENCORI_BASE_URL ||
    !env.BENCH_XAI_KEY
  )
    throw new Error('Missing provider');
  const prices = await fetchCencoriPrices();
  const make = cencori({
    apiKey: env.CENCORI_API_KEY,
    prices,
    timeoutMs: 60000,
    maxRetries: 0,
    tags: ['oren-arena'],
    stream: false,
  });
  const grok = openAICompatibleModel({
    model: 'grok-4.7',
    apiKey: env.BENCH_XAI_KEY,
    baseURL: 'https://api.x.ai/v1',
    stream: false,
    maxRetries: 0,
    timeoutMs: 60000,
    prices: { inputPerMTok: 2, outputPerMTok: 6 },
  });
  const models = [
    ...[
      'gpt-5.5',
      'claude-opus-5-5',
      'gpt-6-astra',
      'claude-fable-5-1',
      'gpt-6.1-sol',
      'claude-sonnet-5-5',
      'gpt-6-luna',
      'claude-haiku-5-5',
    ].map((id) => make(id)),
    grok,
  ];
  const system =
    'Return one bounded research rule. You have no tools or execution authority.';
  const entries = [];
  for (const model of models) {
    const id = model.model;
    try {
      const r = await model.turn({
        system,
        messages: [{ role: 'user', content: brief }],
        tools: [],
        maxOutputTokens: 800,
        maxCostUsd: 0.05,
        signal: AbortSignal.timeout(60000),
      });
      if (
        !r.servedModel ||
        !sameModel(id, r.servedModel) ||
        r.finishReason !== 'stop' ||
        r.message.toolCalls?.length ||
        r.retries
      )
        throw new Error('Unverified');
      const choice = rule.parse(
        JSON.parse(
          r.message.content.trim().replace(/^\x60{3}(json)?\s*|\x60{3}$/g, ''),
        ),
      );
      entries.push({
        id,
        served: r.servedModel,
        choice,
        responseHash: digest(r.message.content),
      });
      process.stdout.write(id + ' accepted\n');
    } catch (err) {
      process.stderr.write(
        id + ' excluded ' + (err instanceof Error ? err.name : 'error') + '\n',
      );
    }
  }
  if (entries.length < 2) throw new Error('Insufficient entrants');
  writeFileSync(
    process.argv[2],
    JSON.stringify(
      {
        system,
        brief,
        createdAt: new Date().toISOString(),
        entries,
        assumedCostBps: BENCH_FEES,
      },
      null,
      2,
    ) + '\n',
    { flag: 'wx' },
  );
}
void generate();

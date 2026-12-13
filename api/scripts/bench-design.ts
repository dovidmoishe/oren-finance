import { writeFileSync } from 'node:fs';
import { loadAppEnv } from '../src/config/env.schema';
import {
  cencori,
  fetchCencoriPrices,
  CENCORI_BASE_URL,
} from '../src/agent-loop/cencori';
import { sleep } from '../src/agent-loop/errors';
import {
  openAICompatibleModel,
  type Prices,
} from '../src/agent-loop/openai-compatible';
import type { ChatModel, Usage } from '../src/agent-loop/types';
import { digest } from '../src/strategies/bench/trial';
import {
  BLIND_MODELS,
  BLIND_PROTOCOL,
  designBatchSchema,
  requestDesign,
  type DesignAnswer,
  type DesignEntry,
  type DesignFailure,
  type DesignOutcome,
} from '../src/strategies/historical/generation';

// The brief and the system prompt are frozen: every cohort is compared on
// these exact bytes. Changing either starts a new study.
const brief = `Invent your own systematic portfolio strategy for a $10,000 research account. Aim for growth with limited drawdowns after fees. Choose any subset of QQQ SPY GLD NVDA AAPL TSLA AMZN MSFT (tokenized xStocks daily USD marks). You choose the thesis, signals, sizing, rotation, exits, cash and state. No dates or knowledge of specific historical events. Daily targets execute at the NEXT session mark, charged 10 basis points on each traded dollar. Long only, each weight 0 to 0.5, aggregate <= 1, remainder cash. No margin. Output one plain JavaScript code block. First line // short strategy name. Second line // one short sentence explaining your approach. Then const params = {}; and function evaluate(ctx,p,state){ ... }. ctx.closes maps each ticker to an array of the last 60 daily prices oldest to newest inclusive, ctx.indexCloses is QQQ. state starts null. Return exactly {targets,checks,state}. targets is an object mapping chosen tickers to fractional weights. checks must be a nonempty array e.g. [{id:"trend_on",label:"Trend active",value:1,threshold:0,pass:true}] with lowercase snake_case id, short label, numeric or null value and threshold and boolean pass. state must be null or a small serializable object. No imports, external calls, randomness, clocks or exports. Use under 1500 tokens.`;
const system =
  'Write one original deterministic strategy for Oren’s isolated JavaScript sandbox. You have no tools or trading authority.';

/** The two models asked at their maker's own endpoint; the rest go through the gateway. */
const DIRECT: Record<string, { baseURL: string; key: 'xai' | 'google' }> = {
  'grok-4.7': { baseURL: 'https://api.x.ai/v1', key: 'xai' },
  'gemini-4-neon': {
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai',
    key: 'google',
  },
};

/** One adapter per model, all with the protocol's time limit and no adapter retries. */
function buildModels(
  keys: { cencori: string; xai: string; google: string },
  prices: Record<string, Prices>,
): ChatModel[] {
  const shared = {
    stream: false,
    maxRetries: 0,
    timeoutMs: BLIND_PROTOCOL.timeoutMs,
  };
  const gateway = cencori({
    ...shared,
    apiKey: keys.cencori,
    prices,
    tags: ['oren-arena'],
  });
  return BLIND_MODELS.map((id) => {
    if (!prices[id]) throw new Error('No catalog price for ' + id);
    const direct = DIRECT[id];
    return direct
      ? openAICompatibleModel({
          ...shared,
          model: id,
          apiKey: keys[direct.key],
          baseURL: direct.baseURL,
          prices: prices[id],
        })
      : gateway(id);
  });
}

async function ask(model: ChatModel): Promise<DesignAnswer> {
  const r = await model.turn({
    system,
    messages: [{ role: 'user', content: brief }],
    tools: [],
    maxOutputTokens: BLIND_PROTOCOL.maxOutputTokens,
    maxCostUsd: BLIND_PROTOCOL.maxCostUsd,
  });
  return {
    content: r.message.content,
    finishReason: r.finishReason,
    toolCalls: r.message.toolCalls?.length ?? 0,
    servedModel: r.servedModel,
    usage: r.usage,
  };
}

const tokens = (usage: Usage) => ({
  inputTokens: usage.inputTokens,
  outputTokens: usage.outputTokens,
  reasoningTokens: usage.reasoningTokens,
});

function toRecord(
  id: string,
  outcome: DesignOutcome,
): { entry: DesignEntry } | { failure: DesignFailure } {
  const attempt = {
    id,
    retries: outcome.retries,
    ms: outcome.ms,
    cost: outcome.usage?.costUsd ?? null,
  };
  if (outcome.ok)
    return {
      entry: {
        ...attempt,
        served: outcome.served,
        source: outcome.source,
        responseHash: digest(outcome.content),
        usage: tokens(outcome.usage),
      },
    };
  return {
    failure: {
      ...attempt,
      reason: outcome.reason,
      ...(outcome.detail ? { detail: outcome.detail } : {}),
      ...(outcome.served !== undefined ? { served: outcome.served } : {}),
      ...(outcome.usage ? { usage: tokens(outcome.usage) } : {}),
    },
  };
}

function loadModels(): Promise<ChatModel[]> {
  const env = loadAppEnv();
  if (
    !env.CENCORI_API_KEY ||
    env.CENCORI_BASE_URL !== CENCORI_BASE_URL ||
    !env.BENCH_XAI_KEY ||
    !env.BENCH_GOOGLE_KEY
  )
    throw new Error('Missing provider');
  const keys = {
    cencori: env.CENCORI_API_KEY,
    xai: env.BENCH_XAI_KEY,
    google: env.BENCH_GOOGLE_KEY,
  };
  return fetchCencoriPrices().then((prices) => buildModels(keys, prices));
}

const write = (to: string, value: unknown) =>
  writeFileSync(to, JSON.stringify(value, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600,
  });

/** One round: all ten models at once, one batch file. */
async function generate() {
  const path = process.argv[2];
  if (!path || process.argv.length !== 3)
    throw new Error('Usage: bench-design.ts <new batch file>');
  const models = await loadModels();
  const startedAt = new Date().toISOString();
  const settled = await Promise.allSettled(
    models.map(async (model) => {
      const id = model.model;
      const outcome = await requestDesign(id, () => ask(model), {
        sleep,
        now: Date.now,
      });
      const note = outcome.ok
        ? 'accepted'
        : `excluded ${outcome.reason} ${outcome.detail ?? ''}`.trimEnd();
      process.stdout.write(`${id} ${note}\n`);
      return toRecord(id, outcome);
    }),
  );
  const records = settled.flatMap((s) =>
    s.status === 'fulfilled' ? [s.value] : [],
  );
  const body = {
    version: 2 as const,
    protocol: { ...BLIND_PROTOCOL },
    system,
    brief,
    startedAt,
    createdAt: new Date().toISOString(),
    entries: records.flatMap((r) => ('entry' in r ? [r.entry] : [])),
    failures: records.flatMap((r) => ('failure' in r ? [r.failure] : [])),
  };
  const stopped = settled.flatMap((s) =>
    s.status === 'rejected' ? [s.reason as unknown] : [],
  );
  if (stopped.length) {
    // A setup fault is nobody's answer. Keep what arrived as evidence, apart
    // from the cohort, and fail the round.
    write(path + '.aborted.json', {
      ...body,
      stopped: stopped.map((e) => (e instanceof Error ? e.message : 'error')),
    });
    throw stopped[0] instanceof Error ? stopped[0] : new Error('Round stopped');
  }
  write(path, designBatchSchema.parse(body));
}

generate().catch((error: unknown) => {
  process.stderr.write(
    (error instanceof Error ? `${error.name}: ${error.message}` : 'error') +
      '\n',
  );
  process.exitCode = 1;
});

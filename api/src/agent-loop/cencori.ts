import { RequestLimiter } from './limiter';
import { openAICompatibleModel, type Prices } from './openai-compatible';
import type { ChatModel } from './types';

/**
 * Models through Cencori's OpenAI-compatible gateway. Cencori only answers
 * turns; the loop, tools and limits stay in Oren.
 *
 * Settings for the project behind the key, in Cencori's dashboard:
 * - Providers → Fallback: off. A fallback answer from another model fails the
 *   turn here (`model_mismatch`), and would corrupt any model comparison.
 * - Response caching: off. Requests also send `x-skip-cache`.
 * - PII protection: off for strategy work. It blocks requests, it does not mask.
 *
 * Every request is logged in full on Cencori's side (7 days on Free, 30 on
 * Pro), so nothing secret goes into a prompt.
 */

export const CENCORI_BASE_URL = 'https://api.cencori.com/v1';
export const CENCORI_CATALOG_URL = 'https://cencori.com/api/models';

/**
 * List prices by model id from Cencori's public catalog. Cencori reports no
 * cost on /v1 (and a zero at the end of a stream), so budgets are counted from
 * these. Managed keys are billed at provider cost, so list prices match.
 * Cached input is priced as full input: budgets err high.
 */
export async function fetchCencoriPrices(
  fetchImpl: typeof fetch = fetch,
  url = CENCORI_CATALOG_URL,
): Promise<Record<string, Prices>> {
  const res = await fetchImpl(url, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`Cencori catalog: HTTP ${res.status}`);
  const body = (await res.json()) as {
    data?: {
      id?: unknown;
      pricing?: { input_per_million?: unknown; output_per_million?: unknown };
    }[];
  };
  const prices: Record<string, Prices> = {};
  for (const m of body.data ?? []) {
    const input = m.pricing?.input_per_million;
    const output = m.pricing?.output_per_million;
    if (
      typeof m.id === 'string' &&
      typeof input === 'number' &&
      typeof output === 'number'
    )
      prices[m.id] = { inputPerMTok: input, outputPerMTok: output };
  }
  return prices;
}

/** Cencori allows 60 writes per 60 s per project; keep a little headroom. */
export const cencoriLimiter = () => new RequestLimiter(58, 60_000);

/** Cencori runs several tool calls per turn only on OpenAI, Anthropic and Google models. */
export function supportsParallelTools(model: string): boolean {
  const m = model.toLowerCase().replace(/^.*\//, '');
  return /^(gpt|o\d|chatgpt|claude|gemini)/.test(m);
}

export interface CencoriOptions {
  apiKey: string;
  baseURL?: string;
  /** Shared by every model on this key. Defaults to one limiter per call of `cencori`. */
  limiter?: RequestLimiter;
  stream?: boolean;
  timeoutMs?: number;
  maxRetries?: number;
  /** Prices by model (see `fetchCencoriPrices`), used when Cencori reports no cost. Without them cost is unknown and USD budgets cannot be enforced. */
  prices?: Record<string, Prices>;
  /** Tags on every request, for filtering Cencori's logs, such as `benchmark`. */
  tags?: string[];
  fetch?: typeof fetch;
}

/** Returns a factory for models on one Cencori project. */
export function cencori(options: CencoriOptions) {
  if (!options.apiKey.trim()) throw new Error('A Cencori key is required');
  const limiter = options.limiter ?? cencoriLimiter();
  const timeoutMs = Math.min(options.timeoutMs ?? 180_000, 300_000);
  return (
    model: string,
    overrides: {
      id?: string;
      acceptModels?: string[];
      parallelToolCalls?: boolean;
    } = {},
  ): ChatModel =>
    openAICompatibleModel({
      model,
      id: overrides.id ?? `cencori/${model}`,
      baseURL: options.baseURL ?? CENCORI_BASE_URL,
      apiKey: options.apiKey,
      stream: options.stream,
      timeoutMs,
      maxRetries: options.maxRetries,
      limiter,
      fetch: options.fetch,
      prices: options.prices?.[model],
      acceptModels: overrides.acceptModels,
      parallelToolCalls:
        overrides.parallelToolCalls ?? supportsParallelTools(model),
      extraBody: (r) => ({
        timeout_ms: timeoutMs,
        ...(r.maxCostUsd !== undefined
          ? { max_cost_usd: Math.max(0.0001, Number(r.maxCostUsd.toFixed(4))) }
          : {}),
      }),
      extraHeaders: (r) => ({
        'x-skip-cache': 'true',
        ...(r.traceId ? { 'X-Cencori-Trace-Id': r.traceId } : {}),
        ...(r.endUserId ? { 'X-Cencori-User-Id': r.endUserId } : {}),
        ...(options.tags?.length
          ? { 'X-Cencori-Tags': options.tags.join(',') }
          : {}),
      }),
    });
}

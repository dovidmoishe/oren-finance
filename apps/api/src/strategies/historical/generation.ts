import { z } from 'zod';
import { AbortedError, ModelError } from '../../agent-loop/errors';
import { sameModel } from '../../agent-loop/openai-compatible';
import type { FinishReason, Usage } from '../../agent-loop/types';
import { extractCode } from '../bench/scenarios/grading';

/**
 * The blind study's generation protocol: one budget for every model, and one
 * rule for what counts as the model's failure. No I/O here; the script in
 * `scripts/bench-design.ts` supplies the network.
 */

/** Every round asks all of these, together. */
export const BLIND_MODELS = [
  'gemini-4-neon',
  'grok-4.7',
  'gpt-5.5',
  'claude-opus-5-5',
  'gpt-6-astra',
  'claude-fable-5-1',
  'gpt-6.1-sol',
  'claude-sonnet-5-5',
  'gpt-6-luna',
  'claude-haiku-5-5',
] as const;

/** The same limits for every model. A change here is a new protocol and a new cohort. */
export const BLIND_PROTOCOL = {
  maxOutputTokens: 16000,
  maxCostUsd: 0.75,
  timeoutMs: 240000,
  /** Retries of a transport or provider error only; never of an answer. */
  providerRetries: 2,
} as const;

export const FAILURE_REASONS = [
  /** Network error, HTTP 429 or 5xx, still failing after the allowed retries. */
  'provider_error',
  /** No complete reply inside the time limit. */
  'timeout',
  /** The reply ended for any reason other than the model finishing it. */
  'truncated',
  /** Another model answered, or the reply named none. */
  'unverified_model',
  /** A finished reply with no strategy code in it. */
  'no_code',
] as const;
export type FailureReason = (typeof FAILURE_REASONS)[number];

const usageSchema = z.object({
  inputTokens: z.number(),
  outputTokens: z.number(),
  reasoningTokens: z.number(),
});

const attemptFields = {
  id: z.string().min(1),
  /** Provider retries used before this outcome. */
  retries: z.number().int().min(0).max(BLIND_PROTOCOL.providerRetries),
  ms: z.number().min(0),
  /** Null when the provider reported no usage, as after a timeout. */
  cost: z.number().min(0).nullable(),
};

export const designEntrySchema = z.object({
  ...attemptFields,
  served: z.string().min(1),
  source: z.string().min(1),
  responseHash: z.string().min(1),
  usage: usageSchema,
});
export type DesignEntry = z.infer<typeof designEntrySchema>;

export const designFailureSchema = z.object({
  ...attemptFields,
  reason: z.enum(FAILURE_REASONS),
  /** The provider's finish reason or error kind; never provider text. */
  detail: z.string().optional(),
  served: z.string().nullable().optional(),
  usage: usageSchema.optional(),
});
export type DesignFailure = z.infer<typeof designFailureSchema>;

/** One round: every model appears once, as an entry or as a failure with a reason. */
export const designBatchSchema = z
  .object({
    version: z.literal(2),
    protocol: z.object({
      maxOutputTokens: z.literal(BLIND_PROTOCOL.maxOutputTokens),
      maxCostUsd: z.literal(BLIND_PROTOCOL.maxCostUsd),
      timeoutMs: z.literal(BLIND_PROTOCOL.timeoutMs),
      providerRetries: z.literal(BLIND_PROTOCOL.providerRetries),
    }),
    system: z.string().min(1),
    brief: z.string().min(1),
    startedAt: z.string().min(1),
    createdAt: z.string().min(1),
    entries: z.array(designEntrySchema),
    failures: z.array(designFailureSchema),
  })
  .superRefine((batch, ctx) => {
    const ids = [...batch.entries, ...batch.failures].map((a) => a.id).sort();
    if (JSON.stringify(ids) !== JSON.stringify([...BLIND_MODELS].sort()))
      ctx.addIssue({
        code: 'custom',
        message: 'a round holds each model exactly once',
      });
  });
export type DesignBatch = z.infer<typeof designBatchSchema>;

/** What an adapter returns for one turn, reduced to what the protocol reads. */
export interface DesignAnswer {
  content: string;
  finishReason: FinishReason;
  toolCalls: number;
  servedModel: string | null;
  usage: Usage;
}

export type AnswerVerdict =
  | { ok: true; source: string; served: string }
  | { ok: false; reason: FailureReason; detail?: string };

/** Judges a reply that arrived. Everything rejected here is the model's own failure. */
export function classifyAnswer(
  id: string,
  answer: DesignAnswer,
): AnswerVerdict {
  if (!answer.servedModel || !sameModel(id, answer.servedModel))
    return { ok: false, reason: 'unverified_model' };
  if (answer.finishReason !== 'stop' || answer.toolCalls > 0)
    return { ok: false, reason: 'truncated', detail: answer.finishReason };
  const source = extractCode(answer.content);
  // `extractCode` falls back to the whole reply, so prose alone would pass
  // for source. A strategy at least names the function the brief asks for.
  if (!/\bevaluate\b/.test(source)) return { ok: false, reason: 'no_code' };
  return { ok: true, source, served: answer.servedModel };
}

/**
 * A failure that says the run is set up wrongly (bad key, rejected request,
 * spent budget). It is nobody's answer, so the round stops instead of
 * recording it against a model.
 */
export class GenerationSetupError extends Error {
  constructor(
    readonly model: string,
    readonly kind: string,
    readonly status: number | undefined,
  ) {
    super(`${model}: ${kind}${status ? ` (HTTP ${status})` : ''}`);
    this.name = 'GenerationSetupError';
  }
}

export type ErrorVerdict =
  | { reason: 'provider_error'; retry: true; detail: string; waitMs?: number }
  | { reason: 'timeout' | 'unverified_model'; retry: false; detail: string };

/** A gateway can cut a request at the limit with a 5xx; that is still the time limit. */
const TIMEOUT_MARGIN_MS = 5000;

/**
 * Sorts a thrown error into the model's failure (never retried), the
 * provider's (retried), or a setup fault (thrown). Unknown errors are bugs
 * and are rethrown as they are.
 */
export function classifyError(
  id: string,
  error: unknown,
  elapsedMs: number,
): ErrorVerdict {
  if (error instanceof AbortedError)
    return { reason: 'timeout', retry: false, detail: 'aborted' };
  if (!(error instanceof ModelError)) throw error;
  if (
    error.kind === 'timeout' ||
    elapsedMs >= BLIND_PROTOCOL.timeoutMs - TIMEOUT_MARGIN_MS
  )
    return { reason: 'timeout', retry: false, detail: error.kind };
  if (error.kind === 'model_mismatch')
    return { reason: 'unverified_model', retry: false, detail: error.kind };
  if (['rate_limited', 'unavailable', 'bad_response'].includes(error.kind))
    return {
      reason: 'provider_error',
      retry: true,
      detail: error.options.status
        ? `${error.kind}:${error.options.status}`
        : error.kind,
      waitMs: error.options.retryAfterMs,
    };
  throw new GenerationSetupError(id, error.kind, error.options.status);
}

export type DesignOutcome =
  | {
      ok: true;
      source: string;
      served: string;
      content: string;
      retries: number;
      ms: number;
      usage: Usage;
    }
  | {
      ok: false;
      reason: FailureReason;
      detail?: string;
      served?: string | null;
      retries: number;
      ms: number;
      usage?: Usage;
    };

const RETRY_WAIT_MS = 5000;
const MAX_RETRY_WAIT_MS = 60000;

/**
 * One model's attempt in a round. Only a provider error is asked again, up to
 * the protocol's limit and with a fresh time limit; an answer, good or bad, is
 * final.
 */
export async function requestDesign(
  id: string,
  turn: () => Promise<DesignAnswer>,
  deps: { sleep: (ms: number) => Promise<void>; now: () => number },
): Promise<DesignOutcome> {
  const started = deps.now();
  for (let retries = 0; ; retries++) {
    const attemptStarted = deps.now();
    let answer: DesignAnswer;
    try {
      answer = await turn();
    } catch (error) {
      const verdict = classifyError(id, error, deps.now() - attemptStarted);
      if (verdict.retry && retries < BLIND_PROTOCOL.providerRetries) {
        await deps.sleep(
          Math.min(
            MAX_RETRY_WAIT_MS,
            verdict.waitMs ?? RETRY_WAIT_MS * (retries + 1),
          ),
        );
        continue;
      }
      return {
        ok: false,
        reason: verdict.reason,
        detail: verdict.detail,
        retries,
        ms: deps.now() - started,
      };
    }
    const verdict = classifyAnswer(id, answer);
    const common = { retries, ms: deps.now() - started, usage: answer.usage };
    return verdict.ok
      ? { ...verdict, ...common, content: answer.content }
      : { ...verdict, ...common, served: answer.servedModel };
  }
}

import { AbortedError, ModelError, sleep, type ModelErrorKind } from './errors';
import type { RequestLimiter } from './limiter';
import type {
  AgentMessage,
  ChatModel,
  FinishReason,
  ModelRequest,
  ModelResponse,
  ToolCall,
  Usage,
} from './types';

/**
 * One turn against any OpenAI-compatible `/chat/completions` API: Cencori,
 * OpenAI, or another gateway. Plain `fetch`, so every byte sent is ours:
 * gateway extras (cost caps, trace ids), streaming with tool-call assembly,
 * retries that honour the server's retry-after, a shared rate limiter, and a
 * check that the model which answered is the model we asked for. A gateway
 * that silently fails over to another model would otherwise corrupt every
 * comparison between models.
 */

export interface Prices {
  /** USD per million input tokens. */
  inputPerMTok: number;
  outputPerMTok: number;
  /** USD per million cached input tokens; defaults to the input price. */
  cachedInputPerMTok?: number;
}

export interface OpenAICompatibleOptions {
  /** Model id the gateway expects, such as `gpt-5.5` or `claude-opus-5-5`. */
  model: string;
  /** Recorded label, such as `cencori/gpt-5.5`. Defaults to the model id. */
  id?: string;
  baseURL: string;
  apiKey: string;
  /** Sent on every request. */
  headers?: Record<string, string>;
  /** Default true. */
  stream?: boolean;
  /** Per attempt. Default 180 s. */
  timeoutMs?: number;
  /** Default 4. */
  maxRetries?: number;
  /** Longest server-advised wait we accept before giving up. Default 120 s. */
  maxRetryWaitMs?: number;
  limiter?: RequestLimiter;
  /** Default true. Set false for providers that return one tool call per turn. */
  parallelToolCalls?: boolean;
  /** Fail when another model answers. Default true. */
  strictModel?: boolean;
  /** Other served ids accepted as this model. */
  acceptModels?: string[];
  /** Used when the gateway reports no cost. */
  prices?: Prices;
  /** Which field carries the output cap. Default `max_tokens`. */
  maxTokensField?: 'max_tokens' | 'max_completion_tokens';
  /** Gateway-specific body fields from a request, such as Cencori's cost cap. */
  extraBody?: (request: ModelRequest) => Record<string, unknown>;
  /** Gateway-specific headers from a request, such as trace ids. */
  extraHeaders?: (request: ModelRequest) => Record<string, string>;
  fetch?: typeof fetch;
  /** Waits between retries. Tests pass a stub; defaults to a real timer. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

type Json = Record<string, unknown>;

const isRecord = (v: unknown): v is Json =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v : 0);

/** True when `served` is `requested`, allowing a provider prefix and a dated or `-latest` suffix. */
export function sameModel(requested: string, served: string): boolean {
  const norm = (s: string) => s.trim().toLowerCase().replace(/^.*\//, '');
  const r = norm(requested);
  const s = norm(served);
  if (r === s) return true;
  const suffix = /^(\d{4}-\d{2}-\d{2}|\d{8}|\d{4}|v\d+(\.\d+)*|latest)$/;
  if (s.startsWith(r + '-') && suffix.test(s.slice(r.length + 1))) return true;
  if (r.startsWith(s + '-') && suffix.test(r.slice(s.length + 1))) return true;
  return false;
}

export function toWireMessages(system: string, messages: AgentMessage[]) {
  const out: Json[] = [];
  if (system) out.push({ role: 'system', content: system });
  for (const m of messages) {
    if (m.role === 'user') out.push({ role: 'user', content: m.content });
    else if (m.role === 'tool')
      out.push({
        role: 'tool',
        tool_call_id: m.toolCallId,
        content: m.content,
      });
    else {
      const wire: Json = { role: 'assistant', content: m.content || null };
      if (m.toolCalls?.length)
        wire.tool_calls = m.toolCalls.map((c) => ({
          ...(c.extra ?? {}),
          id: c.id,
          type: 'function',
          function: { name: c.name, arguments: c.arguments },
        }));
      // Some providers refuse an assistant turn with neither text nor calls.
      if (wire.content === null && !wire.tool_calls) wire.content = '';
      out.push(wire);
    }
  }
  return out;
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content))
    return content
      .map((p) => (isRecord(p) && typeof p.text === 'string' ? p.text : ''))
      .join('');
  return '';
}

function finishOf(reason: unknown, hasCalls: boolean): FinishReason {
  if (hasCalls) return 'tool_calls';
  switch (reason) {
    case 'stop':
    case 'end_turn':
      return 'stop';
    case 'tool_calls':
    case 'function_call':
    case 'tool_use':
      return 'tool_calls';
    case 'length':
    case 'max_tokens':
      return 'length';
    case 'content_filter':
      return 'content_filter';
    default:
      return reason == null ? 'stop' : 'other';
  }
}

function usageOf(body: Json, prices?: Prices): Usage {
  const u = isRecord(body.usage) ? body.usage : {};
  const inputTokens = num(u.prompt_tokens ?? u.input_tokens);
  const outputTokens = num(u.completion_tokens ?? u.output_tokens);
  const promptDetails = isRecord(u.prompt_tokens_details)
    ? u.prompt_tokens_details
    : isRecord(u.input_tokens_details)
      ? u.input_tokens_details
      : {};
  const completionDetails = isRecord(u.completion_tokens_details)
    ? u.completion_tokens_details
    : isRecord(u.output_tokens_details)
      ? u.output_tokens_details
      : {};
  const cachedInputTokens = num(promptDetails.cached_tokens);
  const reasoningTokens = num(completionDetails.reasoning_tokens);
  // Cencori sends cost_usd: 0 at the end of a stream even when tokens were
  // billed; a zero cost for a reply that used tokens is no cost at all.
  const reported = [body.cost_usd, u.cost_usd, u.cost].find(
    (v) =>
      typeof v === 'number' &&
      isFinite(v) &&
      (v > 0 || inputTokens + outputTokens === 0),
  ) as number | undefined;
  const costUsd =
    reported ??
    (prices
      ? ((inputTokens - cachedInputTokens) * prices.inputPerMTok +
          cachedInputTokens *
            (prices.cachedInputPerMTok ?? prices.inputPerMTok) +
          outputTokens * prices.outputPerMTok) /
        1e6
      : null);
  return {
    inputTokens,
    outputTokens,
    cachedInputTokens,
    reasoningTokens,
    costUsd,
  };
}

function parseRetryAfter(headers: Headers, body: unknown): number | undefined {
  const fromBody = (v: unknown): number | undefined => {
    if (!isRecord(v)) return undefined;
    if (typeof v.retry_after_ms === 'number') return v.retry_after_ms;
    return fromBody(v.error);
  };
  const ms = fromBody(body);
  if (ms !== undefined) return ms;
  const header = headers.get('retry-after-ms') ?? headers.get('retry-after');
  if (!header) return undefined;
  if (headers.get('retry-after-ms')) return Number(header) || undefined;
  const seconds = Number(header);
  if (isFinite(seconds)) return seconds * 1000;
  const at = Date.parse(header);
  return isFinite(at) ? Math.max(0, at - Date.now()) : undefined;
}

const PUBLIC_ERRORS: Partial<Record<ModelErrorKind, string>> = {
  rate_limited: 'the model provider is rate limiting requests',
  budget_exceeded: 'the model budget is spent',
  blocked: 'the model provider blocked the request',
  auth: 'the model provider refused the credentials',
  timeout: 'the model provider timed out',
  unavailable: 'the model provider is unavailable',
  bad_request: 'the model provider rejected the request',
};

/** A served model name is provider text; show it only when it looks like one. */
function safeModelName(name: string) {
  return /^[\w.:/@-]{1,80}$/.test(name) ? name : 'another model';
}

function errorFrom(
  status: number,
  headers: Headers,
  body: unknown,
): ModelError {
  const e = isRecord(body) ? body.error : undefined;
  const rawCode: unknown =
    (isRecord(e)
      ? (e.code ?? e.type)
      : typeof e === 'string'
        ? e
        : undefined) ?? (isRecord(body) ? body.code : undefined);
  const code =
    typeof rawCode === 'string' || typeof rawCode === 'number'
      ? String(rawCode)
      : '';
  let kind: ModelErrorKind;
  if (status === 429) kind = 'rate_limited';
  else if (status === 402 || code === 'budget_exceeded')
    kind = 'budget_exceeded';
  else if (code === 'security_violation') kind = 'blocked';
  else if (status === 401 || status === 403) kind = 'auth';
  else if (status === 408) kind = 'timeout';
  else if ([409, 425, 500, 502, 503, 504, 520, 522, 524, 529].includes(status))
    kind = 'unavailable';
  else kind = 'bad_request';
  // Provider text can echo keys, prompts or internal URLs, so only the status
  // and a fixed description leave this function.
  return new ModelError(
    kind,
    `${status}: ${PUBLIC_ERRORS[kind] ?? 'the model provider returned an error'}`,
    {
      status,
      retryAfterMs: parseRetryAfter(headers, body),
      requestId: headers.get('x-request-id'),
    },
  );
}

/** Assembles streamed tool-call fragments by index (or id, for providers that omit it). */
class CallAssembler {
  private readonly calls: {
    id: string;
    name: string;
    args: string;
    extra: Json;
  }[] = [];

  add(fragment: Json) {
    const index =
      typeof fragment.index === 'number' ? fragment.index : undefined;
    const id = typeof fragment.id === 'string' ? fragment.id : undefined;
    let call =
      index !== undefined
        ? this.calls[index]
        : id
          ? this.calls.find((c) => c.id === id)
          : this.calls.at(-1);
    if (!call) {
      call = { id: '', name: '', args: '', extra: {} };
      if (index !== undefined) this.calls[index] = call;
      else this.calls.push(call);
    }
    if (id) call.id = id;
    const fn = isRecord(fragment.function) ? fragment.function : {};
    if (typeof fn.name === 'string') call.name += fn.name;
    if (typeof fn.arguments === 'string') call.args += fn.arguments;
    for (const [k, v] of Object.entries(fragment))
      if (!['index', 'id', 'type', 'function'].includes(k)) call.extra[k] = v;
  }

  done(): ToolCall[] {
    return this.calls.filter(Boolean).map((c, i) => ({
      id: c.id || `call_${i}`,
      name: c.name,
      arguments: c.args,
      ...(Object.keys(c.extra).length ? { extra: c.extra } : {}),
    }));
  }
}

function callsFrom(raw: unknown): ToolCall[] {
  if (!Array.isArray(raw)) return [];
  const a = new CallAssembler();
  raw.forEach((c, i) => isRecord(c) && a.add({ index: i, ...c }));
  return a.done();
}

async function* sseEvents(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let data: string[] = [];
  try {
    for (;;) {
      const { value, done } = await reader.read();
      buffer += done
        ? decoder.decode()
        : decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).replace(/\r$/, '');
        buffer = buffer.slice(nl + 1);
        if (line === '') {
          if (data.length) yield data.join('\n');
          data = [];
        } else if (line.startsWith('data:'))
          data.push(line.slice(5).trimStart());
      }
      if (done) {
        if (buffer.startsWith('data:')) data.push(buffer.slice(5).trimStart());
        if (data.length) yield data.join('\n');
        return;
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export function openAICompatibleModel(
  options: OpenAICompatibleOptions,
): ChatModel {
  const doFetch = options.fetch ?? fetch;
  const wait = options.sleep ?? sleep;
  const url = options.baseURL.replace(/\/+$/, '') + '/chat/completions';
  const stream = options.stream ?? true;
  const maxRetries = options.maxRetries ?? 4;
  const timeoutMs = options.timeoutMs ?? 180_000;
  const maxRetryWaitMs = options.maxRetryWaitMs ?? 120_000;
  const strict = options.strictModel ?? true;

  function body(request: ModelRequest): Json {
    const b: Json = {
      model: options.model,
      messages: toWireMessages(request.system, request.messages),
    };
    if (request.tools.length) {
      b.tools = request.tools.map((t) => ({
        type: 'function',
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parameters,
          ...(t.strict !== undefined ? { strict: t.strict } : {}),
        },
      }));
      const choice = request.toolChoice ?? 'auto';
      b.tool_choice =
        typeof choice === 'string'
          ? choice
          : { type: 'function', function: { name: choice.name } };
      if (request.parallelToolCalls === false) b.parallel_tool_calls = false;
    }
    if (request.maxOutputTokens)
      b[options.maxTokensField ?? 'max_tokens'] = request.maxOutputTokens;
    if (request.temperature !== undefined) b.temperature = request.temperature;
    if (request.reasoningEffort) b.reasoning_effort = request.reasoningEffort;
    if (request.endUserId) b.user = request.endUserId;
    if (stream) {
      b.stream = true;
      b.stream_options = { include_usage: true };
    }
    return { ...b, ...(options.extraBody?.(request) ?? {}) };
  }

  async function once(
    request: ModelRequest,
    signal: AbortSignal,
  ): Promise<Omit<ModelResponse, 'retries' | 'ms'>> {
    let res: Response;
    try {
      res = await doFetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: stream ? 'text/event-stream' : 'application/json',
          authorization: `Bearer ${options.apiKey}`,
          ...(options.headers ?? {}),
          ...(options.extraHeaders?.(request) ?? {}),
        },
        body: JSON.stringify(body(request)),
        signal,
      });
    } catch (e) {
      throw networkError(e, signal);
    }
    const requestId = res.headers.get('x-request-id');
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      let parsed: unknown = text;
      try {
        parsed = JSON.parse(text);
      } catch {
        // Not JSON: keep the text.
      }
      throw errorFrom(res.status, res.headers, parsed);
    }
    const isStream = (res.headers.get('content-type') ?? '').includes(
      'text/event-stream',
    );
    if (!isStream) {
      let json: Json;
      try {
        json = (await res.json()) as Json;
      } catch (e) {
        throw networkError(e, signal, 'the reply was not JSON');
      }
      if (isRecord(json.error)) throw errorFrom(500, res.headers, json);
      const choice =
        Array.isArray(json.choices) && isRecord(json.choices[0])
          ? json.choices[0]
          : {};
      const msg = isRecord(choice.message) ? choice.message : {};
      const toolCalls = callsFrom(msg.tool_calls);
      const content = textOf(msg.content);
      if (content) request.onText?.(content);
      const reasoning = textOf(msg.reasoning_content ?? msg.reasoning);
      return {
        message: {
          role: 'assistant',
          content,
          ...(toolCalls.length ? { toolCalls } : {}),
          ...(reasoning ? { reasoning } : {}),
        },
        finishReason: finishOf(choice.finish_reason, toolCalls.length > 0),
        usage: usageOf(json, options.prices),
        servedModel: typeof json.model === 'string' ? json.model : null,
        requestId: requestId ?? (typeof json.id === 'string' ? json.id : null),
      };
    }

    let content = '';
    let reasoning = '';
    let finish: unknown = null;
    let sawDone = false;
    let servedModel: string | null = null;
    let id: string | null = null;
    let usageBody: Json = {};
    const calls = new CallAssembler();
    try {
      for await (const data of sseEvents(res.body!)) {
        if (data === '[DONE]') {
          sawDone = true;
          break;
        }
        let chunk: Json;
        try {
          chunk = JSON.parse(data) as Json;
        } catch {
          // A malformed event is skipped; the stream's end checks catch a cut reply.
          continue;
        }
        if (isRecord(chunk.error)) throw errorFrom(500, res.headers, chunk);
        if (typeof chunk.model === 'string' && chunk.model)
          servedModel = chunk.model;
        if (typeof chunk.id === 'string' && chunk.id) id = chunk.id;
        if (isRecord(chunk.usage))
          usageBody = { ...usageBody, usage: chunk.usage };
        if (typeof chunk.cost_usd === 'number')
          usageBody.cost_usd = chunk.cost_usd;
        const choice =
          Array.isArray(chunk.choices) && isRecord(chunk.choices[0])
            ? chunk.choices[0]
            : null;
        if (!choice) continue;
        if (choice.finish_reason) finish = choice.finish_reason;
        const delta = isRecord(choice.delta) ? choice.delta : {};
        const text = textOf(delta.content);
        if (text) {
          content += text;
          request.onText?.(text);
        }
        reasoning += textOf(delta.reasoning_content ?? delta.reasoning);
        if (Array.isArray(delta.tool_calls))
          for (const f of delta.tool_calls) if (isRecord(f)) calls.add(f);
      }
    } catch (e) {
      if (e instanceof ModelError) throw e;
      throw networkError(e, signal, 'the stream broke off');
    }
    // A stream cut off mid-reply would otherwise pass for a short answer.
    if (!sawDone && !finish)
      throw new ModelError(
        'unavailable',
        'the stream ended before the reply finished',
      );
    const toolCalls = calls.done();
    return {
      message: {
        role: 'assistant',
        content,
        ...(toolCalls.length ? { toolCalls } : {}),
        ...(reasoning ? { reasoning } : {}),
      },
      finishReason: finishOf(finish, toolCalls.length > 0),
      usage: usageOf(usageBody, options.prices),
      servedModel,
      requestId: requestId ?? id,
    };
  }

  function networkError(
    e: unknown,
    signal: AbortSignal,
    what = 'the request failed',
  ) {
    if (e instanceof ModelError) return e;
    if (signal.aborted)
      return signal.reason instanceof ModelError
        ? signal.reason
        : new AbortedError();
    return new ModelError(
      'unavailable',
      `${what} (${e instanceof Error ? e.name : 'unknown error'})`,
    );
  }

  return {
    id: options.id ?? options.model,
    model: options.model,
    parallelToolCalls: options.parallelToolCalls ?? true,
    async turn(request) {
      const started = Date.now();
      for (let attempt = 0; ; attempt++) {
        if (request.signal?.aborted) throw new AbortedError();
        await options.limiter?.acquire(request.signal);
        const controller = new AbortController();
        const onAbort = () => controller.abort(new AbortedError());
        request.signal?.addEventListener('abort', onAbort, { once: true });
        const timer = setTimeout(
          () =>
            controller.abort(
              new ModelError(
                'timeout',
                `no complete reply within ${timeoutMs} ms`,
              ),
            ),
          timeoutMs,
        );
        try {
          const r = await once(request, controller.signal);
          if (
            strict &&
            r.servedModel &&
            !sameModel(options.model, r.servedModel) &&
            !(options.acceptModels ?? []).some((m) =>
              sameModel(m, r.servedModel!),
            )
          )
            throw new ModelError(
              'model_mismatch',
              `asked for ${options.model} but ${safeModelName(r.servedModel)} answered; turn off gateway fallback for this project`,
              { requestId: r.requestId },
            );
          return { ...r, retries: attempt, ms: Date.now() - started };
        } catch (e) {
          if (e instanceof AbortedError || request.signal?.aborted)
            throw new AbortedError();
          const err =
            e instanceof ModelError
              ? e
              : new ModelError(
                  'bad_response',
                  `the reply could not be read (${e instanceof Error ? e.name : 'unknown error'})`,
                );
          if (err.kind === 'rate_limited' && err.options.retryAfterMs)
            options.limiter?.pause(err.options.retryAfterMs);
          if (!err.retryable || attempt >= maxRetries) throw err;
          const backoff =
            Math.min(30_000, 1000 * 2 ** attempt) *
            (0.75 + Math.random() * 0.5);
          const delay = err.options.retryAfterMs ?? backoff;
          if (delay > maxRetryWaitMs) throw err;
          request.onRetry?.(attempt + 1, Math.round(delay), err.message);
          await wait(delay, request.signal);
        } finally {
          clearTimeout(timer);
          request.signal?.removeEventListener('abort', onAbort);
        }
      }
    },
  };
}

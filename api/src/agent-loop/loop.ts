import { randomUUID } from 'node:crypto';
import { AbortedError, ModelError, ToolFatalError } from './errors';
import { describeIssues, toolSpec, type Tool, type ToolContext } from './tools';
import {
  addUsage,
  emptyUsage,
  type AgentEvent,
  type AgentMessage,
  type AgentResult,
  type ChatModel,
  type ModelResponse,
  type ReasoningEffort,
  type StopReason,
  type ToolCall,
  type ToolRecord,
  type TurnRecord,
  type Usage,
} from './types';

/**
 * Oren's agent loop. The model proposes; Oren runs every tool, checks every
 * input, enforces every limit and records every turn.
 *
 * Per turn: ask the model; if it called tools, validate each call, ask the
 * permission hook, run read-only calls together and the rest one at a time,
 * send the results back and go again. The run ends when the model answers
 * without a tool, a tool ends it with an output (a submit tool), or a limit
 * stops it: turns, tool calls, cost, tokens, wall clock or cancellation.
 * Failures the model can fix (bad JSON, invalid input, unknown tool, a tool
 * error, a denied call) go back to it as tool results; failures it cannot fix
 * stop the run with a plain reason.
 */

export type Permission =
  | { behavior: 'allow'; /** Replaces the model's input. */ input?: unknown }
  | {
      behavior: 'deny';
      /** Shown to the model as the reason. */
      message: string;
      /** Also stop the run. */
      interrupt?: boolean;
    };

export interface AgentLimits {
  /** Model calls. Default 20. */
  maxTurns?: number;
  /** Tool calls across the run. Default 60. */
  maxToolCalls?: number;
  /** Run budget in USD, including subagents. Each request is also capped at what remains. */
  maxCostUsd?: number;
  /** Input plus output tokens across the run. */
  maxTokens?: number;
  /** Wall clock for the whole run. */
  deadlineMs?: number;
  /** Per model reply. */
  maxOutputTokens?: number;
  /** Above this estimated context size, old tool results are replaced by a short note. */
  contextTokens?: number;
}

export interface AgentOptions {
  model: ChatModel;
  system: string;
  /** The new user message. */
  prompt?: string;
  /** Earlier messages, to continue a run. */
  messages?: AgentMessage[];
  tools?: Tool<any>[];
  /**
   * Tools that end the run with an output, such as `submit_strategy`. When
   * set, a reply without a tool call is nudged to call one, and the run only
   * counts as ok when one of them ends it.
   */
  finishTools?: string[];
  limits?: AgentLimits;
  /** Times to nudge a model that stops without calling a finish tool. Default 2. */
  nudges?: number;
  /** Identical failing calls in a row before the run stops as stuck. Default 3. */
  stuckAfter?: number;
  reasoningEffort?: ReasoningEffort;
  temperature?: number;
  /** `required` makes every turn call a tool. Default `auto`. */
  toolChoice?: 'auto' | 'required';
  /** Called before every tool call that passed validation. */
  canUseTool?: (
    call: { id: string; name: string; input: unknown },
    ctx: { runId: string; turn: number },
  ) => Permission | Promise<Permission>;
  onEvent?: (event: AgentEvent) => void;
  signal?: AbortSignal;
  runId?: string;
  /** Stable pseudonymous user id for gateway logs. Never an email or name. */
  endUserId?: string;
}

const DEFAULT_RESULT_CHARS = 20_000;
const DEFAULT_TOOL_TIMEOUT = 60_000;

/** Events pushed from callbacks, read by the generator as they arrive. */
class Channel<T> {
  private items: T[] = [];
  private wake?: () => void;
  private closed = false;
  push(item: T) {
    this.items.push(item);
    this.wake?.();
  }
  close() {
    this.closed = true;
    this.wake?.();
  }
  async *[Symbol.asyncIterator]() {
    for (;;) {
      while (this.items.length) yield this.items.shift()!;
      if (this.closed) return;
      await new Promise<void>((r) => (this.wake = r));
      this.wake = undefined;
    }
  }
}

/** Runs `work`, yielding the events it emits while it runs, and returns its outcome. */
async function* pump<R>(
  work: (emit: (e: AgentEvent) => void) => Promise<R>,
): AsyncGenerator<
  AgentEvent,
  { ok: true; value: R } | { ok: false; error: unknown }
> {
  const channel = new Channel<AgentEvent>();
  const done = work((e) => channel.push(e)).then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  void done.finally(() => channel.close());
  for await (const e of channel) yield e;
  return done;
}

function abortPromise(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    const fail = () =>
      reject(
        signal.reason instanceof Error ? signal.reason : new AbortedError(),
      );
    if (signal.aborted) fail();
    else signal.addEventListener('abort', fail, { once: true });
  });
}

const stableJson = (v: unknown): string =>
  JSON.stringify(v, (_, x: unknown) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(
          Object.entries(x).sort(([a], [b]) => a.localeCompare(b)),
        )
      : x,
  );

const charsOf = (m: AgentMessage) =>
  m.content.length +
  (m.role === 'assistant'
    ? (m.toolCalls ?? []).reduce(
        (n, c) => n + c.arguments.length + c.name.length,
        0,
      )
    : 0);

interface Prepared {
  call: ToolCall;
  tool?: Tool<any>;
  input: unknown;
  /** Set when the call is answered without running the tool. */
  result?: { content: string; isError: boolean; denied: boolean };
  interrupt?: boolean;
}

interface Executed {
  content: string;
  isError: boolean;
  denied: boolean;
  ms: number;
  stop: boolean;
  output: unknown;
  fatal: string | null;
}

/** Streams a run's events; the generator's return value is the result. */
export async function* query(
  options: AgentOptions,
): AsyncGenerator<AgentEvent, AgentResult> {
  const started = Date.now();
  const runId = options.runId ?? randomUUID();
  const limits = options.limits ?? {};
  const maxTurns = limits.maxTurns ?? 20;
  const maxToolCalls = limits.maxToolCalls ?? 60;
  const tools = new Map((options.tools ?? []).map((t) => [t.name, t]));
  if (tools.size !== (options.tools ?? []).length)
    throw new Error('Tool names must be unique');
  const specs = [...tools.values()].map(toolSpec);
  const finishTools = options.finishTools ?? [];
  for (const f of finishTools)
    if (!tools.has(f))
      throw new Error(`Finish tool ${f} is not among the tools`);
  const messages: AgentMessage[] = [...(options.messages ?? [])];
  if (options.prompt) messages.push({ role: 'user', content: options.prompt });
  if (!messages.length) throw new Error('Give a prompt or earlier messages');

  const deadline = limits.deadlineMs
    ? AbortSignal.timeout(limits.deadlineMs)
    : null;
  const signal = AbortSignal.any(
    [options.signal, deadline].filter((s): s is AbortSignal => !!s),
  );
  const usage: Usage = emptyUsage();
  const turns: TurnRecord[] = [];
  const scratch = new Map<string, unknown>();
  const failingCalls = new Map<string, number>();
  let toolCalls = 0;
  let nudgesUsed = 0;
  let empties = 0;
  let lastText = '';
  let output: unknown = null;
  let stopReason: StopReason | null = null;
  let error: string | null = null;
  let contextBase = 0;
  let contextBaseIndex = 0;

  const emit = (e: AgentEvent) => {
    options.onEvent?.(e);
    return e;
  };
  const stop = (reason: StopReason, why: string | null = null) => {
    stopReason = reason;
    error = why;
  };
  const note = (turn: number, text: string) => {
    messages.push({ role: 'user', content: `[Oren] ${text}` });
    return emit({ type: 'note', turn, text });
  };
  const spent = () =>
    limits.maxCostUsd !== undefined &&
    usage.costUsd !== null &&
    usage.costUsd >= limits.maxCostUsd;
  const abortedReason = (): [StopReason, string] =>
    deadline?.aborted
      ? ['deadline', `stopped at the ${limits.deadlineMs} ms deadline`]
      : ['aborted', 'the run was cancelled'];

  /** Replaces the oldest tool results with a note when the context grows past its budget. */
  const elide = () => {
    if (!limits.contextTokens) return;
    const chars = (from: number) =>
      messages.slice(from).reduce((n, m) => n + charsOf(m), 0);
    // The last reported input size plus what was added since, or a character
    // count of everything when that is larger (a gateway may report little).
    const estimate = () =>
      Math.max(
        contextBase + Math.ceil(chars(contextBaseIndex) / 4),
        Math.ceil((options.system.length + chars(0)) / 4),
      );
    if (estimate() <= limits.contextTokens) return;
    // Keep the latest assistant turn's results intact.
    const lastAssistant = messages.findLastIndex((m) => m.role === 'assistant');
    for (
      let i = 0;
      i < lastAssistant && estimate() > limits.contextTokens * 0.7;
      i++
    ) {
      const m = messages[i];
      if (m.role !== 'tool' || m.content.startsWith('[Removed')) continue;
      const removed = m.content.length;
      m.content = `[Removed to save space: ${removed} characters. Call ${m.name} again if you need it.]`;
      if (i < contextBaseIndex)
        contextBase -= Math.floor((removed - m.content.length) / 4);
    }
  };

  async function execute(p: Prepared, turn: number): Promise<Executed> {
    const t0 = Date.now();
    if (p.result)
      return { ...p.result, ms: 0, stop: false, output: null, fatal: null };
    const tool = p.tool!;
    const timeoutMs = tool.timeoutMs ?? DEFAULT_TOOL_TIMEOUT;
    const toolSignal = AbortSignal.any([
      signal,
      AbortSignal.timeout(timeoutMs),
    ]);
    const ctx: ToolContext = {
      runId,
      turn,
      signal: toolSignal,
      addUsage: (u) => addUsage(usage, u),
      scratch,
    };
    const base = { denied: false, stop: false, output: null, fatal: null };
    try {
      const out = await Promise.race([
        Promise.resolve().then(() => tool.run(p.input, ctx)),
        abortPromise(toolSignal),
      ]);
      const r = typeof out === 'string' ? { content: out } : out;
      return {
        ...base,
        content: r.content,
        isError: !!r.isError,
        ms: Date.now() - t0,
        stop: !!r.stop && !r.isError,
        output: r.output ?? null,
      };
    } catch (e) {
      if (signal.aborted) throw new AbortedError();
      const ms = Date.now() - t0;
      if (toolSignal.aborted)
        return {
          ...base,
          content: `Error: ${tool.name} timed out after ${timeoutMs} ms.`,
          isError: true,
          ms,
        };
      const message = e instanceof Error ? e.message : String(e);
      if (e instanceof ToolFatalError)
        return {
          ...base,
          content: `Error: ${message}`,
          isError: true,
          ms,
          fatal: message,
        };
      return { ...base, content: `Error: ${message}`, isError: true, ms };
    }
  }

  yield emit({ type: 'start', runId, model: options.model.id });

  for (let turn = 1; ; turn++) {
    if (signal.aborted) {
      stop(...abortedReason());
      break;
    }
    if (turn > maxTurns) {
      stop('max_turns', `stopped after ${maxTurns} turns`);
      break;
    }
    if (spent()) {
      stop(
        'budget',
        `spent $${usage.costUsd!.toFixed(4)} of the $${limits.maxCostUsd} budget`,
      );
      break;
    }
    if (
      limits.maxTokens &&
      usage.inputTokens + usage.outputTokens >= limits.maxTokens
    ) {
      stop(
        'budget',
        `used ${usage.inputTokens + usage.outputTokens} of ${limits.maxTokens} tokens`,
      );
      break;
    }
    if (turn === maxTurns && maxTurns > 1 && finishTools.length)
      yield note(
        turn,
        `This is your last turn. Call ${finishTools.join(' or ')} now with your best result.`,
      );
    elide();

    const remaining =
      limits.maxCostUsd !== undefined
        ? Math.max(0, limits.maxCostUsd - (usage.costUsd ?? 0))
        : undefined;
    const reply = yield* pump<ModelResponse>((push) =>
      options.model.turn({
        system: options.system,
        messages,
        tools: specs,
        toolChoice: specs.length ? (options.toolChoice ?? 'auto') : undefined,
        parallelToolCalls: options.model.parallelToolCalls,
        maxOutputTokens: limits.maxOutputTokens,
        temperature: options.temperature,
        reasoningEffort: options.reasoningEffort,
        maxCostUsd: remaining,
        traceId: runId,
        endUserId: options.endUserId,
        signal,
        onText: (delta) => push(emit({ type: 'text', turn, delta })),
        onRetry: (attempt, waitMs, why) =>
          push(emit({ type: 'retry', turn, attempt, waitMs, why })),
      }),
    );
    if (!reply.ok) {
      const e = reply.error;
      if (e instanceof AbortedError || signal.aborted) stop(...abortedReason());
      else if (e instanceof ModelError && e.kind === 'budget_exceeded')
        stop(
          'budget',
          `the gateway refused the request at its cost cap: ${e.message}`,
        );
      else
        stop(
          'model_error',
          e instanceof ModelError ? `${e.kind}: ${e.message}` : String(e),
        );
      break;
    }
    const response = reply.value;
    addUsage(usage, response.usage);
    const message = response.message;
    messages.push(message);
    contextBase = response.usage.inputTokens + response.usage.outputTokens;
    contextBaseIndex = messages.length;
    yield emit({ type: 'assistant', turn, message });
    if (message.content) lastText = message.content;
    const record: TurnRecord = {
      turn,
      requestedModel: options.model.model,
      servedModel: response.servedModel,
      requestId: response.requestId,
      finishReason: response.finishReason,
      ms: response.ms,
      retries: response.retries,
      usage: response.usage,
      text: message.content,
      tools: [],
    };

    const calls = message.toolCalls ?? [];
    if (!calls.length) {
      turns.push(record);
      yield emit({ type: 'turn', record });
      if (!message.content.trim()) {
        if (++empties >= 2) {
          stop('stuck', 'the model replied empty twice');
          break;
        }
        yield note(turn, 'Your reply was empty. Continue the task.');
        continue;
      }
      if (finishTools.length && nudgesUsed < (options.nudges ?? 2)) {
        nudgesUsed++;
        yield note(
          turn,
          `You have not finished. To finish, call ${finishTools.join(' or ')}; your text reply alone does nothing.`,
        );
        continue;
      }
      stop('end_turn');
      break;
    }

    // Answer every call, even ones that will not run, so the transcript stays valid.
    const overLimit = toolCalls + calls.length > maxToolCalls;
    toolCalls += calls.length;
    const prepared: Prepared[] = [];
    for (const call of calls) {
      const tool = tools.get(call.name);
      const refuse = (content: string, denied = false): Prepared => ({
        call,
        input: null,
        result: { content, isError: true, denied },
      });
      if (overLimit) {
        prepared.push(
          refuse(
            `Not run: the run's limit of ${maxToolCalls} tool calls was reached.`,
          ),
        );
        continue;
      }
      if (!tool) {
        prepared.push(
          refuse(
            `Error: there is no tool named ${call.name}. Tools: ${[...tools.keys()].join(', ')}.`,
          ),
        );
        continue;
      }
      let raw: unknown;
      try {
        raw = call.arguments.trim() ? JSON.parse(call.arguments) : {};
      } catch {
        prepared.push(
          refuse(
            `Error: the arguments were not valid JSON${response.finishReason === 'length' ? ' (your reply hit the output limit; send less at once)' : ''}. Send one JSON object.`,
          ),
        );
        continue;
      }
      const parsed = tool.input.safeParse(raw);
      if (!parsed.success) {
        prepared.push(
          refuse(
            `Error: invalid input for ${tool.name}:\n${describeIssues(parsed.error)}`,
          ),
        );
        continue;
      }
      let input: unknown = parsed.data;
      if (options.canUseTool) {
        let decision: Permission;
        try {
          decision = await options.canUseTool(
            { id: call.id, name: call.name, input },
            { runId, turn },
          );
        } catch (e) {
          decision = {
            behavior: 'deny',
            message: `the permission check failed: ${e instanceof Error ? e.message : String(e)}`,
          };
        }
        if (decision.behavior === 'deny') {
          prepared.push({
            ...refuse(`Not allowed: ${decision.message}`, true),
            interrupt: decision.interrupt,
          });
          continue;
        }
        if (decision.input !== undefined) input = decision.input;
      }
      prepared.push({ call, tool, input });
    }

    // Consecutive read-only calls run together; any other call runs alone, in order.
    const groups: Prepared[][] = [];
    for (const p of prepared) {
      const last = groups.at(-1);
      if (p.tool?.readOnly && last?.every((q) => q.tool?.readOnly || q.result))
        last.push(p);
      else if (p.result && last) last.push(p);
      else groups.push([p]);
    }
    const results = new Map<Prepared, Executed>();
    let aborted = false;
    for (const group of groups) {
      const ran = yield* pump((push) =>
        Promise.all(
          group.map(async (p) => {
            if (!p.result)
              push(
                emit({
                  type: 'tool_start',
                  turn,
                  call: p.call,
                  input: p.input,
                }),
              );
            const r = await execute(p, turn);
            results.set(p, r);
            push(
              emit({
                type: 'tool_end',
                turn,
                call: p.call,
                content: r.content,
                isError: r.isError,
                denied: r.denied,
                ms: r.ms,
              }),
            );
          }),
        ),
      );
      if (!ran.ok) {
        aborted = true;
        break;
      }
    }

    let finished: Executed | null = null;
    let fatal: string | null = null;
    let interrupted = false;
    let stuck: string | null = null;
    for (const p of prepared) {
      const r: Executed = results.get(p) ?? {
        content: 'Not run: the run was cancelled.',
        isError: true,
        denied: false,
        ms: 0,
        stop: false,
        output: null,
        fatal: null,
      };
      const limit = p.tool?.maxResultChars ?? DEFAULT_RESULT_CHARS;
      const content =
        r.content.length > limit
          ? `${r.content.slice(0, limit)}\n[Cut: ${r.content.length - limit} more characters. Ask for less at once.]`
          : r.content;
      messages.push({
        role: 'tool',
        toolCallId: p.call.id,
        name: p.call.name,
        content,
        ...(r.isError ? { isError: true } : {}),
      });
      const tr: ToolRecord = {
        id: p.call.id,
        name: p.call.name,
        input: p.input,
        ms: r.ms,
        isError: r.isError,
        denied: r.denied,
        resultChars: content.length,
      };
      record.tools.push(tr);
      const key = `${p.call.name}:${p.input === null ? p.call.arguments : stableJson(p.input)}`;
      if (r.isError) {
        const n = (failingCalls.get(key) ?? 0) + 1;
        failingCalls.set(key, n);
        if (n >= (options.stuckAfter ?? 3))
          stuck = `${p.call.name} failed the same way ${n} times`;
      } else failingCalls.delete(key);
      if (r.fatal) fatal ??= r.fatal;
      if (p.interrupt) interrupted = true;
      if (r.stop && !finished) finished = r;
    }
    turns.push(record);
    yield emit({ type: 'turn', record });

    if (aborted || signal.aborted) stop(...abortedReason());
    else if (fatal) stop('tool_error', fatal);
    else if (interrupted)
      stop('interrupted', 'a permission check stopped the run');
    else if (finished) {
      output = finished.output;
      stop('output');
    } else if (overLimit)
      stop('max_tool_calls', `stopped at ${maxToolCalls} tool calls`);
    else if (stuck) stop('stuck', stuck);
    if (stopReason) break;
  }

  const reason = (stopReason as StopReason | null) ?? 'end_turn';
  const result: AgentResult = {
    runId,
    model: options.model.id,
    stopReason: reason,
    ok: reason === 'output' || (reason === 'end_turn' && !finishTools.length),
    text: lastText,
    output,
    error:
      error ??
      (reason === 'end_turn' && finishTools.length
        ? `finished without calling ${finishTools.join(' or ')}`
        : null),
    messages,
    turns,
    usage,
    toolCalls,
    ms: Date.now() - started,
  };
  yield emit({ type: 'done', result });
  return result;
}

/** Runs to the end and returns the result. Use `onEvent` to watch it. */
export async function runAgent(options: AgentOptions): Promise<AgentResult> {
  const run = query(options);
  for (;;) {
    const next = await run.next();
    if (next.done) return next.value;
  }
}

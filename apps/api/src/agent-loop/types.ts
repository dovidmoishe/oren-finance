/**
 * Provider-neutral types for Oren's agent loop. The loop runs in Oren: a model
 * gateway (Cencori, OpenAI, any OpenAI-compatible API) only answers one turn
 * at a time, and every tool call runs here, under Oren's checks and limits.
 */

export interface ToolCall {
  /** Provider id, echoed back with the result. */
  id: string;
  name: string;
  /** Arguments exactly as the model sent them, so the transcript replays faithfully. */
  arguments: string;
  /** Provider fields on the call (such as Gemini thought signatures), echoed back unchanged. */
  extra?: Record<string, unknown>;
}

export type AgentMessage =
  | { role: 'user'; content: string }
  | {
      role: 'assistant';
      content: string;
      toolCalls?: ToolCall[];
      /** Reasoning text some providers return. Kept for the record, not sent back. */
      reasoning?: string;
    }
  | {
      role: 'tool';
      toolCallId: string;
      name: string;
      content: string;
      isError?: boolean;
    };

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  /** Input tokens served from the provider's prompt cache. */
  cachedInputTokens: number;
  reasoningTokens: number;
  /** Null when neither the gateway nor a price table gave a cost. */
  costUsd: number | null;
}

export const emptyUsage = (): Usage => ({
  inputTokens: 0,
  outputTokens: 0,
  cachedInputTokens: 0,
  reasoningTokens: 0,
  costUsd: 0,
});

export function addUsage(into: Usage, more: Partial<Usage>): Usage {
  into.inputTokens += more.inputTokens ?? 0;
  into.outputTokens += more.outputTokens ?? 0;
  into.cachedInputTokens += more.cachedInputTokens ?? 0;
  into.reasoningTokens += more.reasoningTokens ?? 0;
  // One unknown cost makes the total unknown rather than quietly low.
  into.costUsd =
    into.costUsd === null || more.costUsd === null
      ? null
      : into.costUsd + (more.costUsd ?? 0);
  return into;
}

/** A tool as the model sees it. */
export interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema of the arguments object. */
  parameters: Record<string, unknown>;
  /** Asks the provider to hold arguments to the schema exactly (OpenAI strict mode). */
  strict?: boolean;
}

export type ReasoningEffort =
  'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface ModelRequest {
  system: string;
  messages: AgentMessage[];
  tools: ToolSpec[];
  /** `required` makes the model call a tool; a name forces that tool. */
  toolChoice?: 'auto' | 'none' | 'required' | { name: string };
  /** False asks for one tool call per turn. */
  parallelToolCalls?: boolean;
  maxOutputTokens?: number;
  temperature?: number;
  reasoningEffort?: ReasoningEffort;
  /** Hard cap on this one request's cost, enforced by the gateway when it supports it. */
  maxCostUsd?: number;
  /** Ties gateway logs to an Oren run. */
  traceId?: string;
  /** Stable end-user id for gateway logs and per-user limits. Never an email or name. */
  endUserId?: string;
  signal?: AbortSignal;
  /** Streamed text, as it arrives. */
  onText?: (delta: string) => void;
  /** Before each retry. Text streamed so far for this turn is void: the retry starts it again. */
  onRetry?: (attempt: number, waitMs: number, why: string) => void;
}

export type FinishReason =
  'stop' | 'tool_calls' | 'length' | 'content_filter' | 'other';

export interface ModelResponse {
  message: Extract<AgentMessage, { role: 'assistant' }>;
  finishReason: FinishReason;
  usage: Usage;
  /** The model that actually answered, as the gateway reports it. */
  servedModel: string | null;
  /** Gateway request id, for support and log lookups. */
  requestId: string | null;
  /** Retries the adapter made before this answer. */
  retries: number;
  ms: number;
}

/** One model behind one gateway. Adapters live next to this file. */
export interface ChatModel {
  /** Provider and model as recorded with every run, such as `cencori/gpt-5.5`. */
  id: string;
  /** The model id sent to the gateway. */
  model: string;
  /** False for providers that cannot return several tool calls in one turn. */
  parallelToolCalls: boolean;
  turn(request: ModelRequest): Promise<ModelResponse>;
}

export type StopReason =
  /** The model answered without calling a tool. */
  | 'end_turn'
  /** A tool ended the run with its output (such as a submit tool). */
  | 'output'
  | 'max_turns'
  | 'max_tool_calls'
  | 'budget'
  | 'deadline'
  | 'aborted'
  /** The same failing call repeated, or the model kept replying empty. */
  | 'stuck'
  /** A permission check said to stop the whole run. */
  | 'interrupted'
  | 'model_error'
  | 'tool_error';

export interface ToolRecord {
  id: string;
  name: string;
  input: unknown;
  ms: number;
  isError: boolean;
  denied: boolean;
  /** What the model was sent, after truncation. */
  resultChars: number;
}

/** One model call and the tools it asked for. */
export interface TurnRecord {
  turn: number;
  requestedModel: string;
  servedModel: string | null;
  requestId: string | null;
  finishReason: FinishReason;
  ms: number;
  retries: number;
  usage: Usage;
  text: string;
  tools: ToolRecord[];
}

export type AgentEvent =
  | { type: 'start'; runId: string; model: string }
  | { type: 'text'; turn: number; delta: string }
  | {
      type: 'assistant';
      turn: number;
      message: Extract<AgentMessage, { role: 'assistant' }>;
    }
  | { type: 'tool_start'; turn: number; call: ToolCall; input: unknown }
  | {
      type: 'tool_end';
      turn: number;
      call: ToolCall;
      content: string;
      isError: boolean;
      denied: boolean;
      ms: number;
    }
  | { type: 'turn'; record: TurnRecord }
  /** Something the loop told the model, such as "your last turn". */
  | { type: 'note'; turn: number; text: string }
  | {
      type: 'retry';
      turn: number;
      attempt: number;
      waitMs: number;
      why: string;
    }
  | { type: 'done'; result: AgentResult };

export interface AgentResult<Output = unknown> {
  runId: string;
  model: string;
  stopReason: StopReason;
  /** True when the run ended on its own terms: end_turn or output. */
  ok: boolean;
  /** Last assistant text. */
  text: string;
  /** Set when a tool ended the run with an output. */
  output: Output | null;
  /** Plain-language reason for any stop other than end_turn or output. */
  error: string | null;
  messages: AgentMessage[];
  turns: TurnRecord[];
  usage: Usage;
  toolCalls: number;
  ms: number;
}

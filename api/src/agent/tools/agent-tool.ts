import type { AgentArtifact } from '../../../types/agent';
import type { DripCaller } from '../../drip/drip-access';
import type { CompanyBriefCitation } from '../company-brief.service';

export interface AgentToolResult {
  output: unknown;
  /** Concise view for the model. The full `output` is what gets persisted. */
  modelOutput?: unknown;
  companySources?: CompanyBriefCitation[];
  artifact?: AgentArtifact;
}

/** Server-side facts about the conversation, never taken from model args. */
export interface AgentToolContext extends DripCaller {
  walletAddress?: string;
  signal?: AbortSignal;
  /** The chat thread this call belongs to, so background work can point back to it. */
  threadId?: string;
  /** The gateway id of the chat model answering, for tools that pick a model to work with. */
  chatModel?: string;
}

/** What the app shows while a tool runs and once it is done, in plain words, e.g. "Listing your strategies". */
export interface ToolActivityText {
  readonly running: string;
  readonly done: string;
}

export type ToolDefinition = {
  type: 'function';
  name: string;
  description: string;
  strict: true;
  parameters: Record<string, unknown>;
};

/** Model arguments after `asRecord`; every field is still untrusted. */
export type ToolInput = Record<string, unknown>;

/**
 * One agent tool. The registry finds it by `name`, charges the paid-provider
 * budget when `paid` is set, and hides it (schema and dispatch) for callers
 * where `availableFor` returns false.
 */
export interface AgentTool {
  readonly name: string;
  /** Omitted for tools the server dispatches but never offers to the model. */
  readonly definition?: ToolDefinition;
  /** Shown in the chat while the call runs; the raw tool name never reaches the user. */
  readonly activity: ToolActivityText;
  /** Same class of paid provider call as the HTTP provider bucket. */
  readonly paid?: boolean;
  availableFor?(caller: DripCaller): boolean;
  /** Read-only tools the terminal may call. Off unless set. */
  readonly terminalSafe?: boolean;
  /** Rebuilds the artifact from the stored `output`, when a thread is reopened. */
  restoreArtifact?(output: unknown): AgentArtifact | undefined;
  execute(
    input: ToolInput,
    context: AgentToolContext,
  ): Promise<AgentToolResult>;
}

/** Every agent tool, in the order the model sees their schemas. */
export const AGENT_TOOLS = Symbol('AGENT_TOOLS');

export const stringSchema = { type: 'string' };
export const numberSchema = { type: 'number' };
export const nullableStringSchema = { type: ['string', 'null'] };
export const nullableNumberSchema = { type: ['number', 'null'] };
export const nullableBooleanSchema = { type: ['boolean', 'null'] };

export const chartRangeSchema = {
  type: ['string', 'null'],
  enum: ['1D', '1W', '1M', '3M', '1Y', 'ALL', null],
};

export const socialTimeframeSchema = {
  type: ['string', 'null'],
  enum: ['7D', '30D', '90D', 'ALL', null],
};

export function tool(
  name: string,
  description: string,
  properties: Record<string, unknown>,
): ToolDefinition {
  return {
    type: 'function',
    name,
    description,
    strict: true,
    parameters: {
      type: 'object',
      properties,
      required: Object.keys(properties),
      additionalProperties: false,
    },
  };
}

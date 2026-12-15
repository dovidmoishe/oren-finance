/**
 * The chat model wire types and their parser, shared by the web and mobile apps.
 * No imports, so Metro can load it from this watched folder (apps/mobile/metro.config.js).
 */

/**
 * The company behind a model, such as "openai", "anthropic", "google" or "xai".
 * Open, so the server can add a provider without a client release; clients
 * show a generic mark for one they have no logo for.
 */
export type AgentModelProvider = string;

/** One chat model the server offers. `weight` is the allowance each message spends. */
export interface AgentModelOption {
  id: string;
  label: string;
  provider: AgentModelProvider;
  /** The provider's display name, such as "Google". */
  providerName: string;
  weight: number;
  canAuthor: boolean;
}

export interface AgentModelsResponse {
  models: AgentModelOption[];
  selected: string;
  defaultModel: string;
  allowance: { limit: number; used: number; remaining: number; resetsAt: string | null } | null;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

function parseOption(v: unknown): AgentModelOption {
  if (
    !isRecord(v) ||
    typeof v.id !== "string" ||
    typeof v.label !== "string" ||
    typeof v.provider !== "string" ||
    !v.provider ||
    typeof v.providerName !== "string" ||
    !isCount(v.weight) ||
    typeof v.canAuthor !== "boolean"
  )
    throw new Error("Unexpected chat model");
  return {
    id: v.id,
    label: v.label,
    provider: v.provider,
    providerName: v.providerName,
    weight: v.weight,
    canAuthor: v.canAuthor,
  };
}

function parseAllowance(v: unknown): AgentModelsResponse["allowance"] {
  if (v === null) return null;
  if (
    !isRecord(v) ||
    !isCount(v.limit) ||
    !isCount(v.used) ||
    !isCount(v.remaining) ||
    (v.resetsAt !== null && typeof v.resetsAt !== "string")
  )
    throw new Error("Unexpected chat model allowance");
  return { limit: v.limit, used: v.used, remaining: v.remaining, resetsAt: v.resetsAt };
}

/** `GET /agent/models` and `PUT /me/agent-model`, checked before the picker or the cache trusts them. */
export function parseAgentModels(value: unknown): AgentModelsResponse {
  if (!isRecord(value) || !Array.isArray(value.models) || typeof value.selected !== "string" || typeof value.defaultModel !== "string")
    throw new Error("Unexpected chat models response");
  return {
    models: value.models.map(parseOption),
    selected: value.selected,
    defaultModel: value.defaultModel,
    allowance: parseAllowance(value.allowance ?? null),
  };
}

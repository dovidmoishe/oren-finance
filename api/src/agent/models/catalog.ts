import type { Prices } from '../../agent-loop/openai-compatible';
/**
 * The chat models a user may pick. At most four, set by server config
 * (`AGENT_MODELS`), so a model can be switched off without a deploy of code.
 * Clients only ever send a catalog id; a raw model name is never accepted.
 *
 * Weights come from Cencori's list prices (USD per million tokens, input /
 * output, 2026-12-09): gpt-5-mini 0.15 / 0.60, claude-sonnet-5-5 2 / 10,
 * gpt-5.5 5 / 15, claude-opus-5-5 4 / 20. Sonnet costs half of Opus on both
 * sides, and GPT-5.5 and Opus cost about the same on chat's input-heavy turns.
 * Fast stays at 1 so the daily allowance still means "messages" on the default.
 */

export const AGENT_MODEL_IDS = [
  'fast',
  'gpt-5.5',
  'claude-sonnet',
  'claude-opus',
] as const;

export type AgentModelId = (typeof AGENT_MODEL_IDS)[number];

export type AgentModelProvider = 'openai' | 'anthropic';

export interface AgentModelEntry {
  id: AgentModelId;
  label: string;
  provider: AgentModelProvider;
  /** The model id sent to the gateway. */
  gatewayModel: string;
  /** Allowance spent per message. */
  weight: number;
  /** Strong enough to write strategy code. */
  canAuthor: boolean;
  /** List prices, so each round's cost is known on every gateway. */
  prices: Prices;
  enabled: boolean;
}

export const DEFAULT_AGENT_MODEL: AgentModelId = 'fast';

type Definition = Omit<AgentModelEntry, 'enabled' | 'gatewayModel'> & {
  /** Unset for `fast`, which follows OPENAI_MODEL. */
  gatewayModel?: string;
};

const DEFINITIONS: Record<AgentModelId, Definition> = {
  fast: {
    id: 'fast',
    label: 'Fast',
    provider: 'openai',
    weight: 1,
    canAuthor: false,
    // gpt-5-mini; OPENAI_MODEL can point `fast` elsewhere, so keep them in step.
    prices: { inputPerMTok: 0.15, outputPerMTok: 0.6 },
  },
  'gpt-5.5': {
    id: 'gpt-5.5',
    label: 'GPT-5.5',
    provider: 'openai',
    gatewayModel: 'gpt-5.5',
    weight: 6,
    canAuthor: true,
    prices: { inputPerMTok: 5, outputPerMTok: 15 },
  },
  'claude-sonnet': {
    id: 'claude-sonnet',
    label: 'Claude Sonnet',
    provider: 'anthropic',
    gatewayModel: 'claude-sonnet-5-5',
    weight: 3,
    canAuthor: false,
    prices: { inputPerMTok: 2, outputPerMTok: 10 },
  },
  'claude-opus': {
    id: 'claude-opus',
    label: 'Claude Opus',
    provider: 'anthropic',
    gatewayModel: 'claude-opus-5-5',
    weight: 6,
    canAuthor: true,
    prices: { inputPerMTok: 4, outputPerMTok: 20 },
  },
};

/** The gateway chat runs on, or null when no key is set (chat then fails as it does today). */
export type ChatGateway = 'openai' | 'cencori';

export interface CatalogConfig {
  /** `AGENT_MODELS`. */
  models: readonly AgentModelId[];
  /** `AGENT_CHAT_GATEWAY`. */
  gateway: ChatGateway;
  /** `OPENAI_MODEL`: what `fast` runs. */
  fastModel: string;
  hasOpenAIKey: boolean;
  hasCencoriKey: boolean;
}

export interface AgentModelCatalog {
  gateway: ChatGateway | null;
  /** Every catalog entry, in display order. */
  entries: AgentModelEntry[];
  defaultId: AgentModelId;
}

/**
 * Cencori only when asked for and keyed; otherwise OpenAI directly, which
 * offers OpenAI models only. With no new env set this is `fast` on OpenAI,
 * exactly what chat ran before the catalog.
 */
export function buildCatalog(config: CatalogConfig): AgentModelCatalog {
  const gateway: ChatGateway | null =
    config.gateway === 'cencori' && config.hasCencoriKey
      ? 'cencori'
      : config.hasOpenAIKey
        ? 'openai'
        : null;
  const listed = new Set(config.models.length ? config.models : ['fast']);
  const entries = AGENT_MODEL_IDS.map((id): AgentModelEntry => {
    const definition = DEFINITIONS[id];
    return {
      ...definition,
      gatewayModel: definition.gatewayModel ?? config.fastModel,
      // Without any key `fast` stays listed, and the turn fails as before.
      enabled:
        listed.has(id) &&
        (definition.provider === 'openai' || gateway === 'cencori'),
    };
  });
  const enabled = entries.filter((entry) => entry.enabled);
  const defaultId = enabled.some((entry) => entry.id === DEFAULT_AGENT_MODEL)
    ? DEFAULT_AGENT_MODEL
    : (enabled[0]?.id ?? DEFAULT_AGENT_MODEL);
  if (!enabled.length) {
    const fast = entries.find((entry) => entry.id === DEFAULT_AGENT_MODEL)!;
    fast.enabled = true;
  }
  return { gateway, entries, defaultId };
}

export function isAgentModelId(value: unknown): value is AgentModelId {
  return (
    typeof value === 'string' &&
    (AGENT_MODEL_IDS as readonly string[]).includes(value)
  );
}

/**
 * The gateway model that writes strategy code for a user: their chat model
 * when it can author, else GPT-5.5. Takes a catalog id, never a raw name.
 */
export function resolveAuthorModel(catalogId?: string | null): string {
  const definition = isAgentModelId(catalogId)
    ? DEFINITIONS[catalogId]
    : undefined;
  return definition?.canAuthor && definition.gatewayModel
    ? definition.gatewayModel
    : DEFINITIONS['gpt-5.5'].gatewayModel!;
}

const MAX_OUTPUT_TOKENS = 16_000;

/** The most output tokens a budget buys at a model's list price, kept within sane bounds. */
export function outputTokensWithin(usd: number, prices: Prices): number {
  const tokens = Math.floor((usd / prices.outputPerMTok) * 1_000_000);
  return Math.max(256, Math.min(MAX_OUTPUT_TOKENS, tokens));
}

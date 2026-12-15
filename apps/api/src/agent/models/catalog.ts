import type { Prices } from '../../agent-loop/openai-compatible';
/**
 * The chat models a user may pick. Server config (`AGENT_MODELS`) chooses
 * which are on, so a model can be switched on or off without a deploy of
 * code, and clients render whatever `GET /agent/models` returns.
 * Clients only ever send a catalog id; a raw model name is never accepted.
 *
 * Prices are Cencori's list prices (USD per million tokens, input / output,
 * https://cencori.com/api/models, 2026-12-14). Every model but `fast` and the
 * OpenAI ones needs the Cencori gateway.
 *
 * Gemini through Cencori (checked 2026-12-14): the first turn works, but
 * any turn that sends a tool result back is rejected by Google ("Role
 * 'function' is not supported"), streamed or not. Chat and strategy writing
 * both run tool loops, so the Gemini models are `blocked` until Cencori fixes
 * it; then delete `blocked` from them.
 *
 * `canAuthor`: passed every StrategyBench and AdaptationBench trial in the
 * published bench (app/content/bench/study.json). Sonnet, Haiku, Luna, Grok
 * and Gemini Neon missed at least one, so their users' strategy code is
 * written by GPT-5.5 instead.
 */

export const AGENT_MODEL_IDS = [
  'fast',
  'gpt-6-luna',
  'gpt-6-sol',
  'gpt-5.5',
  'gpt-6-astra',
  'claude-haiku',
  'claude-sonnet',
  'claude-opus',
  'claude-fable',
  'gemini-hydrogen',
  'gemini-neon',
  'grok',
] as const;

export type AgentModelId = (typeof AGENT_MODEL_IDS)[number];

export type AgentModelProvider = 'openai' | 'anthropic' | 'google' | 'xai';

/** Display names, sent with each model so clients need no list of their own. */
export const PROVIDER_NAMES: Record<AgentModelProvider, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google',
  xai: 'xAI',
};

export interface AgentModelEntry {
  id: AgentModelId;
  label: string;
  provider: AgentModelProvider;
  /** The model id sent to the gateway. */
  gatewayModel: string;
  /** Allowance spent per message; see `messageWeight`. */
  weight: number;
  /** Strong enough to write strategy code. */
  canAuthor: boolean;
  /** List prices, so each round's cost is known on every gateway. */
  prices: Prices;
  enabled: boolean;
}

export const DEFAULT_AGENT_MODEL: AgentModelId = 'fast';

/**
 * Allowance one message spends: three quarters of a blend that weighs input
 * three to one (chat turns are input-heavy), at least 1. Keeps `fast` at 1, so
 * the daily allowance still means "messages" on the default, and gives
 * Sonnet 3 and Opus 6 as before.
 */
export function messageWeight(prices: Prices): number {
  const blended = 0.75 * prices.inputPerMTok + 0.25 * prices.outputPerMTok;
  return Math.max(1, Math.round(0.75 * blended));
}

type Definition = Omit<
  AgentModelEntry,
  'enabled' | 'gatewayModel' | 'weight'
> & {
  /** Unset for `fast`, which follows OPENAI_MODEL. */
  gatewayModel?: string;
  /**
   * Why the model cannot run Oren's tool loops yet. A blocked model is never
   * enabled, whatever `AGENT_MODELS` says, and never writes strategy code.
   */
  blocked?: string;
};

/** Cencori rejects Gemini turns that carry tool results; see the note at the top. */
const GEMINI_TOOL_RESULTS =
  "Cencori sends tool results to Gemini with a role Google rejects ('function')";

const DEFINITIONS: Record<AgentModelId, Definition> = {
  fast: {
    id: 'fast',
    label: 'Fast',
    provider: 'openai',
    canAuthor: false,
    // gpt-5-mini; OPENAI_MODEL can point `fast` elsewhere, so keep them in step.
    prices: { inputPerMTok: 0.15, outputPerMTok: 0.6 },
  },
  'gpt-6-luna': {
    id: 'gpt-6-luna',
    label: 'GPT-6 Luna',
    provider: 'openai',
    gatewayModel: 'gpt-6-luna',
    canAuthor: false,
    prices: { inputPerMTok: 0.1, outputPerMTok: 0.5 },
  },
  'gpt-6-sol': {
    id: 'gpt-6-sol',
    label: 'GPT-6.1 Sol',
    provider: 'openai',
    gatewayModel: 'gpt-6.1-sol',
    canAuthor: true,
    prices: { inputPerMTok: 2, outputPerMTok: 10 },
  },
  'gpt-5.5': {
    id: 'gpt-5.5',
    label: 'GPT-5.5',
    provider: 'openai',
    gatewayModel: 'gpt-5.5',
    canAuthor: true,
    prices: { inputPerMTok: 5, outputPerMTok: 15 },
  },
  'gpt-6-astra': {
    id: 'gpt-6-astra',
    label: 'GPT-6 Astra',
    provider: 'openai',
    gatewayModel: 'gpt-6-astra',
    canAuthor: true,
    prices: { inputPerMTok: 10, outputPerMTok: 50 },
  },
  'claude-haiku': {
    id: 'claude-haiku',
    label: 'Claude Haiku',
    provider: 'anthropic',
    gatewayModel: 'claude-haiku-5-5',
    canAuthor: false,
    prices: { inputPerMTok: 0.1, outputPerMTok: 0.5 },
  },
  'claude-sonnet': {
    id: 'claude-sonnet',
    label: 'Claude Sonnet',
    provider: 'anthropic',
    gatewayModel: 'claude-sonnet-5-5',
    canAuthor: false,
    prices: { inputPerMTok: 2, outputPerMTok: 10 },
  },
  'claude-opus': {
    id: 'claude-opus',
    label: 'Claude Opus',
    provider: 'anthropic',
    gatewayModel: 'claude-opus-5-5',
    canAuthor: true,
    prices: { inputPerMTok: 4, outputPerMTok: 20 },
  },
  'claude-fable': {
    id: 'claude-fable',
    label: 'Claude Fable',
    provider: 'anthropic',
    gatewayModel: 'claude-fable-5-1',
    canAuthor: true,
    prices: { inputPerMTok: 10, outputPerMTok: 50 },
  },
  'gemini-hydrogen': {
    id: 'gemini-hydrogen',
    label: 'Gemini 4 Hydrogen',
    provider: 'google',
    gatewayModel: 'gemini-4-hydrogen',
    canAuthor: true,
    prices: { inputPerMTok: 1.5, outputPerMTok: 7.5 },
    blocked: GEMINI_TOOL_RESULTS,
  },
  'gemini-neon': {
    id: 'gemini-neon',
    label: 'Gemini 4 Neon',
    provider: 'google',
    gatewayModel: 'gemini-4-neon',
    canAuthor: false,
    prices: { inputPerMTok: 3, outputPerMTok: 15 },
    blocked: GEMINI_TOOL_RESULTS,
  },
  grok: {
    id: 'grok',
    label: 'Grok 4.7',
    provider: 'xai',
    gatewayModel: 'grok-4.7',
    canAuthor: false,
    prices: { inputPerMTok: 2, outputPerMTok: 6 },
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
  /** Models `AGENT_MODELS` lists that stay off, and why. */
  blocked: { id: AgentModelId; reason: string }[];
}

/**
 * Cencori only when asked for and keyed; otherwise OpenAI directly, which
 * offers OpenAI models only (Claude, Gemini and Grok need Cencori). With no
 * new env set this is `fast` on OpenAI,
 * exactly what chat ran before the catalog.
 */
export function buildCatalog(config: CatalogConfig): AgentModelCatalog {
  const gateway: ChatGateway | null =
    config.gateway === 'cencori' && config.hasCencoriKey
      ? 'cencori'
      : config.hasOpenAIKey
        ? 'openai'
        : null;
  const listed = new Set(config.models);
  const offerAll = !listed.size && gateway === 'cencori';
  if (!listed.size && !offerAll) listed.add(DEFAULT_AGENT_MODEL);
  const blocked: AgentModelCatalog['blocked'] = [];
  const entries = AGENT_MODEL_IDS.map((id): AgentModelEntry => {
    const { blocked: reason, ...definition } = DEFINITIONS[id];
    if (reason && listed.has(id)) blocked.push({ id, reason });
    return {
      ...definition,
      gatewayModel: definition.gatewayModel ?? config.fastModel,
      weight: messageWeight(definition.prices),
      // Without any key `fast` stays listed, and the turn fails as before.
      enabled:
        (offerAll || listed.has(id)) &&
        !reason &&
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
  return { gateway, entries, defaultId, blocked };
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
  return definition?.canAuthor && !definition.blocked && definition.gatewayModel
    ? definition.gatewayModel
    : DEFINITIONS['gpt-5.5'].gatewayModel!;
}

const MAX_OUTPUT_TOKENS = 16_000;

/** The most output tokens a budget buys at a model's list price, kept within sane bounds. */
export function outputTokensWithin(usd: number, prices: Prices): number {
  const tokens = Math.floor((usd / prices.outputPerMTok) * 1_000_000);
  return Math.max(256, Math.min(MAX_OUTPUT_TOKENS, tokens));
}

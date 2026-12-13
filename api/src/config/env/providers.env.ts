import { z } from 'zod';
import { AGENT_MODEL_IDS, type AgentModelId } from '../../agent/models/catalog';
import {
  baseUrl,
  choice,
  flag,
  integerAtLeast,
  list,
  positiveNumber,
  text,
} from '../env-fields';

const SEC_EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const DEFAULT_DRIP_API_BASE_URL = 'https://dripstack.com';
const DEFAULT_DRIP_REQUEST_TIMEOUT_MS = 12_000;

/** Third-party data and model providers. */
export interface ProvidersEnv {
  DUNE_API_KEY?: string;
  DUNE_API_BASE_URL: string;
  DUNE_UPLOAD_NAMESPACE?: string;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL: string;
  ANTHROPIC_API_KEY?: string;
  /** Optional direct provider credentials for synthetic Bench requests only. */
  BENCH_XAI_KEY?: string;
  BENCH_PUBLIC_ENABLED: boolean;
  BENCH_ARENA_ENABLED: boolean;
  BENCH_GOOGLE_KEY?: string;
  /** Cencori project key (`csk_...`): model turns for Oren's own agent loop (`src/agent-loop`). */
  CENCORI_API_KEY?: string;
  CENCORI_BASE_URL: string;
  /**
   * Chat models users may pick, by catalog id (`src/agent/models/catalog.ts`).
   * Unset means `fast` only, which is OPENAI_MODEL.
   */
  AGENT_MODELS: AgentModelId[];
  /**
   * Where chat turns go: `openai` (default, OPENAI_API_KEY) or `cencori`
   * (CENCORI_API_KEY, needed for Claude models). Without a Cencori key chat
   * stays on OpenAI and only OpenAI models are offered.
   */
  AGENT_CHAT_GATEWAY: 'openai' | 'cencori';
  /** Hard cap in USD on one chat message, across all its model rounds. */
  AGENT_MESSAGE_MAX_USD: number;
  /** CoinGecko key: daily prices for ETFs Tokens has no stock-market feed for (`src/coingecko`). */
  COINGECKO_API_KEY?: string;
  COINGECKO_BASE_URL: string;
  /** Server-side Drip integration switch. */
  DRIP_ENABLED: boolean;
  /** Signed-in app access; keep separate from the provider integration switch. */
  DRIP_PUBLIC_RESEARCH_ENABLED: boolean;
  /** Server-only. Sent as `Authorization: Bearer`. Never returned to clients. */
  DRIP_API_KEY?: string;
  DRIP_API_BASE_URL: string;
  DRIP_REQUEST_TIMEOUT_MS: number;
  /**
   * Operator mailbox for the SEC EDGAR User-Agent. Unset or invalid disables
   * company-facts fetches. Do not invent an address.
   */
  SEC_CONTACT_EMAIL?: string;
  /**
   * Server-only keys for published values on the official US macro calendar.
   * Release dates need none. BLS works without a key at a lower daily limit;
   * without BEA_API_KEY or CENSUS_API_KEY, GDP, PCE, and retail sales show
   * dates without values.
   */
  BLS_API_KEY?: string;
  BEA_API_KEY?: string;
  CENSUS_API_KEY?: string;
}

/** Unset or invalid disables SEC fetches rather than failing boot. */
const secContactEmail = () =>
  text().transform((value) =>
    value && value.length <= 254 && SEC_EMAIL.test(value) ? value : undefined,
  );

/** Catalog ids; unset is `fast` only. An unknown id fails boot rather than quietly dropping a model. */
const agentModels = () =>
  list().transform((ids, ctx): AgentModelId[] => {
    if (!ids.length) return ['fast'];
    const unknown = ids.filter(
      (id) => !(AGENT_MODEL_IDS as readonly string[]).includes(id),
    );
    if (unknown.length) {
      ctx.addIssue({
        code: 'custom',
        message: `has unknown model ids: ${unknown.join(', ')} (known: ${AGENT_MODEL_IDS.join(', ')})`,
      });
      return z.NEVER;
    }
    return [...new Set(ids)] as AgentModelId[];
  });

export const providerFields = {
  DUNE_API_KEY: text(),
  DUNE_API_BASE_URL: baseUrl('https://api.dune.com/api/v1'),
  DUNE_UPLOAD_NAMESPACE: text(),
  OPENAI_API_KEY: text(),
  OPENAI_MODEL: text().transform((value) => value || 'gpt-5.4-mini'),
  ANTHROPIC_API_KEY: text(),
  BENCH_XAI_KEY: text(),
  BENCH_PUBLIC_ENABLED: flag(false),
  BENCH_ARENA_ENABLED: flag(false),
  BENCH_GOOGLE_KEY: text(),
  CENCORI_API_KEY: text(),
  CENCORI_BASE_URL: baseUrl('https://api.cencori.com/v1'),
  AGENT_MODELS: agentModels(),
  AGENT_CHAT_GATEWAY: choice(
    ['openai', 'cencori'] as const,
    'openai',
    (value) => `must be openai or cencori, got "${value}"`,
  ),
  AGENT_MESSAGE_MAX_USD: positiveNumber(1),
  COINGECKO_API_KEY: text(),
  COINGECKO_BASE_URL: baseUrl('https://pro-api.coingecko.com/api/v3'),
  DRIP_ENABLED: flag(false),
  DRIP_PUBLIC_RESEARCH_ENABLED: flag(false),
  DRIP_API_KEY: text(),
  DRIP_API_BASE_URL: baseUrl(DEFAULT_DRIP_API_BASE_URL),
  DRIP_REQUEST_TIMEOUT_MS: integerAtLeast(1, DEFAULT_DRIP_REQUEST_TIMEOUT_MS),
  SEC_CONTACT_EMAIL: secContactEmail(),
  BLS_API_KEY: text(),
  BEA_API_KEY: text(),
  CENSUS_API_KEY: text(),
};

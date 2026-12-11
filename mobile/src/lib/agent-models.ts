import type { AgentModelOption, AgentModelsResponse } from '@/types'

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0

function parseOption(v: unknown): AgentModelOption {
  if (
    !isRecord(v) ||
    typeof v.id !== 'string' ||
    typeof v.label !== 'string' ||
    (v.provider !== 'openai' && v.provider !== 'anthropic') ||
    !isCount(v.weight) ||
    typeof v.canAuthor !== 'boolean'
  )
    throw new Error('Unexpected chat model')
  return { id: v.id, label: v.label, provider: v.provider, weight: v.weight, canAuthor: v.canAuthor }
}

function parseAllowance(v: unknown): AgentModelsResponse['allowance'] {
  if (v === null) return null
  if (
    !isRecord(v) ||
    !isCount(v.limit) ||
    !isCount(v.used) ||
    !isCount(v.remaining) ||
    (v.resetsAt !== null && typeof v.resetsAt !== 'string')
  )
    throw new Error('Unexpected chat model allowance')
  return { limit: v.limit, used: v.used, remaining: v.remaining, resetsAt: v.resetsAt }
}

/** `GET /agent/models` and `PUT /me/agent-model`, checked before the picker or the cache trusts them. */
export function parseAgentModels(value: unknown): AgentModelsResponse {
  if (
    !isRecord(value) ||
    !Array.isArray(value.models) ||
    typeof value.selected !== 'string' ||
    typeof value.defaultModel !== 'string'
  )
    throw new Error('Unexpected chat models response')
  return {
    models: value.models.map(parseOption),
    selected: value.selected,
    defaultModel: value.defaultModel,
    allowance: parseAllowance(value.allowance ?? null),
  }
}

/**
 * The model the composer shows: this session's pick while the server still offers it,
 * else the saved choice, else the first model on offer.
 */
export function currentModel(data: AgentModelsResponse, picked: string | undefined): AgentModelOption | undefined {
  const find = (id: string | undefined) => (id ? data.models.find((m) => m.id === id) : undefined)
  return find(picked) ?? find(data.selected) ?? data.models[0]
}

/** Whether a session pick is still on offer; one switched off since would be refused by the server. */
export function isOffered(data: AgentModelsResponse, picked: string | undefined) {
  return Boolean(picked && data.models.some((m) => m.id === picked))
}

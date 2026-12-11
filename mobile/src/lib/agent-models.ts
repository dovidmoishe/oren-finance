import type { AgentModelOption, AgentModelsResponse } from '@/types'

// The web app's parser, so both clients accept exactly the same responses.
export { parseAgentModels } from '../../../app/components/agent/agent-models-wire'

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

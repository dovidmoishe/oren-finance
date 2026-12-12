import { fetch as expoFetch } from 'expo/fetch'
import { apiRequest, buildApiUrl, toApiError } from './api-client'
import { normalizeEvent, normalizeMessage } from './agent-artifacts'
import { parseAgentSseChunk } from './agent-sse'
import { DEMO_MODE } from './config'
import { demoAgentModels, demoAgentStream } from './demo-fixtures'
import { parseAgentModels } from '@/lib/agent-models'
import { sessionAuthorization } from './session-token'
import type { AgentRequest, AgentStreamEvent, AgentThreadMessagesResponse } from '@/types'

/**
 * Streams one agent turn. React Native's built-in fetch cannot read a response
 * body incrementally, so this uses expo/fetch, which exposes a readable stream.
 */
export async function streamAgentMessage(
  request: AgentRequest,
  onEvent: (event: AgentStreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  if (DEMO_MODE) return demoAgentStream(request, onEvent, signal)

  const response = await expoFetch(buildApiUrl('/agent/message/stream'), {
    method: 'POST',
    headers: { Accept: 'text/event-stream', 'Content-Type': 'application/json', ...(await sessionAuthorization()) },
    body: JSON.stringify(request),
    signal,
  })
  if (!response.ok) throw toApiError(response.status, await response.json().catch(() => undefined))
  if (!response.body) throw new Error('Oren could not start answering. Try again.')

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    const parsed = parseAgentSseChunk(buffer, done ? '' : decoder.decode(value, { stream: true }), done)
    buffer = parsed.buffer
    for (const event of parsed.events) onEvent(normalizeEvent(event))
    if (done) return
  }
}

export function getAgentThreadMessages(threadId: string, walletAddress: string) {
  if (DEMO_MODE) return Promise.resolve<AgentThreadMessagesResponse | undefined>(undefined)
  return apiRequest<AgentThreadMessagesResponse>(`/agent/threads/${encodeURIComponent(threadId)}/messages`, {
    query: { walletAddress },
    authenticated: true,
  }).then((response) => ({ ...response, messages: response.messages.map(normalizeMessage) }))
}

/** The chat models on offer, the saved choice and the allowance left for this wallet. */
export async function getAgentModels(walletAddress: string, signal?: AbortSignal) {
  if (DEMO_MODE) return demoAgentModels()
  return parseAgentModels(
    await apiRequest<unknown>('/agent/models', { query: { walletAddress }, authenticated: true, signal }),
  )
}

/** Saves the chat model for next time. A chat setting only: it moves no money. */
export async function saveAgentModel(model: string) {
  if (DEMO_MODE) return demoAgentModels(model)
  return parseAgentModels(
    await apiRequest<unknown>('/me/agent-model', { method: 'PUT', body: { model }, authenticated: true }),
  )
}

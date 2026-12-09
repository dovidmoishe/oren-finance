import { create } from 'zustand'
import { getAgentThreadMessages, streamAgentMessage } from '@/services/agent-service'
import { readRecentThreads, writeRecentThreads } from '@/services/preferences-service'
import type { AgentDisplayMessage, AgentPageContext, AgentRecentThread, AgentRequest, AgentStreamEvent } from '@/types'

const MAX_RECENTS = 20
let activeController: AbortController | undefined

interface AgentState {
  walletAddress?: string
  threadId?: string
  messages: AgentDisplayMessage[]
  recentThreads: AgentRecentThread[]
  isSending: boolean
  isLoadingHistory: boolean
  error?: string
  lastRequest?: AgentRequest
  initialize: (walletAddress: string) => void
  newChat: () => void
  openThread: (threadId: string) => Promise<void>
  send: (message: string, context?: AgentPageContext) => Promise<void>
  stop: () => void
  retry: () => Promise<void>
}

export const useAgentStore = create<AgentState>((set, get) => ({
  messages: [],
  recentThreads: [],
  isSending: false,
  isLoadingHistory: false,

  initialize(walletAddress) {
    if (get().walletAddress === walletAddress) return
    activeController?.abort()
    set({
      walletAddress,
      threadId: undefined,
      messages: [],
      recentThreads: readRecentThreads(walletAddress),
      isSending: false,
      error: undefined,
    })
  },

  newChat() {
    activeController?.abort()
    set({ threadId: undefined, messages: [], isSending: false, error: undefined, lastRequest: undefined })
  },

  async openThread(threadId) {
    const walletAddress = get().walletAddress
    if (!walletAddress || get().threadId === threadId) return
    activeController?.abort()
    set({ threadId, messages: [], isLoadingHistory: true, error: undefined })
    try {
      const history = await getAgentThreadMessages(threadId, walletAddress)
      if (get().threadId !== threadId) return
      set({ messages: history?.messages ?? [], isLoadingHistory: false })
    } catch (error) {
      if (get().threadId === threadId) set({ isLoadingHistory: false, error: messageOf(error) })
    }
  },

  async send(message, context) {
    const { walletAddress, threadId, isSending } = get()
    const text = message.trim()
    if (!walletAddress || !text || isSending) return

    const request: AgentRequest = { walletAddress, threadId, message: text, context }
    const userMessage: AgentDisplayMessage = {
      id: `local-${Date.now()}`,
      role: 'user',
      content: text,
      createdAt: new Date().toISOString(),
    }
    activeController = new AbortController()
    const controller = activeController
    set((state) => ({
      messages: [...state.messages, userMessage],
      isSending: true,
      error: undefined,
      lastRequest: request,
    }))

    try {
      await streamAgentMessage(request, (event) => set((state) => applyEvent(state, event)), controller.signal)
    } catch (error) {
      if (controller.signal.aborted) {
        set((state) => ({ messages: markInterrupted(state.messages) }))
      } else {
        set({ error: messageOf(error) })
      }
    } finally {
      if (activeController === controller) activeController = undefined
      set({ isSending: false })
    }
  },

  stop() {
    activeController?.abort()
  },

  async retry() {
    const last = get().lastRequest
    if (!last) return
    // Drop the failed user turn so it is not shown twice.
    set((state) => ({ messages: state.messages.slice(0, -1) }))
    await get().send(last.message, last.context)
  },
}))

function applyEvent(state: AgentState, event: AgentStreamEvent): Partial<AgentState> {
  switch (event.type) {
    case 'turn_started': {
      const recentThreads = rememberThread(state, event.threadId)
      return {
        threadId: event.threadId,
        recentThreads,
        messages: [
          ...state.messages,
          { ...event.message, content: '', streaming: true, activities: [], artifacts: [] },
        ],
      }
    }
    case 'assistant_delta':
      return { messages: updateStreaming(state.messages, (m) => ({ ...m, content: m.content + event.delta })) }
    case 'assistant_reset':
      return { messages: updateStreaming(state.messages, (m) => ({ ...m, content: '' })) }
    case 'tool_started':
      return {
        messages: updateStreaming(state.messages, (m) => ({
          ...m,
          activities: [...(m.activities ?? []), { callId: event.callId, toolName: event.toolName, status: 'running' }],
        })),
      }
    case 'tool_completed':
      return {
        messages: updateStreaming(state.messages, (m) => ({
          ...m,
          activities: (m.activities ?? []).map((a) => (a.callId === event.callId ? { ...a, status: 'completed' } : a)),
          artifacts: event.artifact ? [...(m.artifacts ?? []), event.artifact] : m.artifacts,
        })),
      }
    case 'tool_failed':
      return {
        messages: updateStreaming(state.messages, (m) => ({
          ...m,
          activities: (m.activities ?? []).map((a) =>
            a.callId === event.callId ? { ...a, status: 'failed', error: event.error } : a,
          ),
        })),
      }
    case 'turn_completed':
      return {
        threadId: event.threadId,
        messages: updateStreaming(state.messages, (m) => ({
          ...m,
          ...event.message,
          activities: m.activities,
          artifacts: event.artifacts ?? event.message.artifacts ?? m.artifacts,
          streaming: false,
        })),
      }
    case 'turn_failed':
      return {
        error: event.error.message,
        messages: updateStreaming(state.messages, (m) => ({ ...m, streaming: false, interrupted: true })),
      }
  }
}

function updateStreaming(messages: AgentDisplayMessage[], update: (m: AgentDisplayMessage) => AgentDisplayMessage) {
  const index = messages.findLastIndex((m) => m.role === 'assistant' && m.streaming)
  if (index < 0) return messages
  const next = messages.slice()
  next[index] = update(next[index])
  return next
}

function markInterrupted(messages: AgentDisplayMessage[]) {
  return updateStreaming(messages, (m) => ({ ...m, streaming: false, interrupted: true }))
}

function rememberThread(state: AgentState, threadId: string): AgentRecentThread[] {
  const firstUser = state.messages.find((m) => m.role === 'user')?.content ?? 'New chat'
  const existing = state.recentThreads.find((t) => t.id === threadId)
  const entry: AgentRecentThread = {
    id: threadId,
    title: existing?.title ?? firstUser.slice(0, 60),
    updatedAt: new Date().toISOString(),
  }
  const recentThreads = [entry, ...state.recentThreads.filter((t) => t.id !== threadId)].slice(0, MAX_RECENTS)
  if (state.walletAddress) writeRecentThreads(state.walletAddress, recentThreads)
  return recentThreads
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : 'Oren could not answer. Try again.'
}

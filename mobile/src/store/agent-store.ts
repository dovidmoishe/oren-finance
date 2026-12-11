import { create } from 'zustand'
import { getAgentThreadMessages, streamAgentMessage } from '@/services/agent-service'
import { readRecentThreads, writeRecentThreads } from '@/services/preferences-service'
import { useComposerDraft } from './composer-draft-store'
import type {
  AgentDisplayMessage,
  AgentPageContext,
  AgentRecentThread,
  AgentRequest,
  AgentStreamEvent,
  AgentTag,
} from '@/types'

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
  /** The agent the last message tagged, so Retry asks it again. */
  lastAgent?: AgentTag
  /** The chat model picked this session; unset, the server uses the saved choice. */
  model?: string
  setModel: (model: string | undefined) => void
  initialize: (walletAddress: string) => void
  newChat: () => void
  openThread: (threadId: string) => Promise<void>
  /** `agent`: one of the user's agents, tagged to answer from its own records. */
  send: (message: string, context?: AgentPageContext, agent?: AgentTag) => Promise<void>
  /**
   * A message from the chat itself (composer, starters, follow-up suggestions): it goes to the
   * agent tagged in the composer, if any, so every way of asking reaches the same one.
   */
  sendFromChat: (message: string) => Promise<void>
  stop: () => void
  retry: () => Promise<void>
}

export const useAgentStore = create<AgentState>((set, get) => ({
  messages: [],
  recentThreads: [],
  isSending: false,
  isLoadingHistory: false,

  setModel(model) {
    set({ model })
  },

  initialize(walletAddress) {
    if (get().walletAddress === walletAddress) return
    activeController?.abort()
    set({
      walletAddress,
      threadId: undefined,
      messages: [],
      recentThreads: readRecentThreads(walletAddress),
      // Another account starts from its own saved model, not the last account's pick.
      model: undefined,
      isSending: false,
      error: undefined,
    })
  },

  newChat() {
    activeController?.abort()
    // A new chat starts untagged; "Ask {name}" tags its agent right after.
    useComposerDraft.getState().tag(null)
    set({
      threadId: undefined,
      messages: [],
      isSending: false,
      error: undefined,
      lastRequest: undefined,
      lastAgent: undefined,
    })
  },

  async openThread(threadId) {
    const walletAddress = get().walletAddress
    if (!walletAddress || get().threadId === threadId) return
    activeController?.abort()
    useComposerDraft.getState().tag(null)
    set({ threadId, messages: [], isLoadingHistory: true, error: undefined })
    try {
      const history = await getAgentThreadMessages(threadId, walletAddress)
      if (get().threadId !== threadId) return
      set({ messages: history?.messages ?? [], isLoadingHistory: false })
    } catch (error) {
      if (get().threadId === threadId) set({ isLoadingHistory: false, error: messageOf(error) })
    }
  },

  async send(message, context, agent) {
    const { walletAddress, threadId, isSending, model } = get()
    const text = message.trim()
    if (!walletAddress || !text || isSending) return

    const request: AgentRequest = { walletAddress, threadId, message: text, context, model, agentId: agent?.id }
    const now = new Date().toISOString()
    const userMessage: AgentDisplayMessage = {
      id: `local-user-${Date.now()}`,
      role: 'user',
      content: text,
      createdAt: now,
      agent,
    }
    // The reply streams into this placeholder; turn_completed swaps in the server's copy.
    const replyMessage: AgentDisplayMessage = {
      id: `local-reply-${Date.now()}`,
      role: 'assistant',
      content: '',
      createdAt: now,
      streaming: true,
      activities: [],
      artifacts: [],
      // The tagged agent answers, so its name shows over the reply while it streams.
      agent,
    }
    activeController = new AbortController()
    const controller = activeController
    set((state) => ({
      messages: [...state.messages, userMessage, replyMessage],
      isSending: true,
      error: undefined,
      lastRequest: request,
      lastAgent: agent,
    }))

    try {
      await streamAgentMessage(
        request,
        (event) =>
          set((state) => {
            const next = applyEvent({ messages: state.messages, userMessageId: userMessage.id }, event)
            return event.type === 'turn_started'
              ? { ...next, recentThreads: rememberThread(state, event.threadId) }
              : next
          }),
        controller.signal,
      )
    } catch (error) {
      set((state) => ({
        messages: markInterrupted(state.messages),
        error: controller.signal.aborted ? state.error : messageOf(error),
      }))
    } finally {
      if (activeController === controller) activeController = undefined
      set({ isSending: false })
    }
  },

  sendFromChat(message) {
    return get().send(message, undefined, useComposerDraft.getState().tagged ?? undefined)
  },

  stop() {
    activeController?.abort()
  },

  async retry() {
    const { lastRequest: last, lastAgent } = get()
    if (!last) return
    // Drop the failed turn (question and partial reply) so it is not shown twice.
    set((state) => {
      const lastQuestion = state.messages.findLastIndex((m) => m.role === 'user')
      return { messages: lastQuestion < 0 ? state.messages : state.messages.slice(0, lastQuestion) }
    })
    await get().send(last.message, last.context, lastAgent)
  },
}))

interface StreamState {
  messages: AgentDisplayMessage[]
  /** Local id of the question this turn answers; turn_started fills in the server's copy under it. */
  userMessageId: string
}

/** Applies one stream event to the chat. Pure, so the turn lifecycle is testable without a network. */
export function applyEvent(
  state: StreamState,
  event: AgentStreamEvent,
): { messages: AgentDisplayMessage[]; threadId?: string; error?: string } {
  switch (event.type) {
    case 'turn_started':
      return {
        threadId: event.threadId,
        // The server's copy keeps the local id: the id keys the turn on screen, and a new one
        // would remount the turn and play its entry animation a second time.
        messages: state.messages.map((m) => (m.id === state.userMessageId ? { ...event.message, id: m.id } : m)),
      }
    case 'assistant_delta':
      return { messages: updateStreaming(state.messages, (m) => ({ ...m, content: m.content + event.delta })) }
    case 'assistant_reset':
      return { messages: updateStreaming(state.messages, (m) => ({ ...m, content: '' })) }
    case 'tool_started':
      return {
        messages: updateStreaming(state.messages, (m) => ({
          ...m,
          activities: [
            ...(m.activities ?? []),
            { callId: event.callId, toolName: event.toolName, label: event.label, status: 'running' },
          ],
        })),
      }
    case 'tool_completed':
      return {
        messages: updateStreaming(state.messages, (m) => ({
          ...m,
          activities: (m.activities ?? []).map((a) =>
            a.callId === event.callId ? { ...a, status: 'completed', label: event.label ?? a.label } : a,
          ),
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
          // Keeps the placeholder's id for the same reason as turn_started: no remount, no second fade.
          id: m.id,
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

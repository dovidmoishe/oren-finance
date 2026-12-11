import { describe, expect, it, jest } from '@jest/globals'
import type { AgentDisplayMessage, AgentStreamEvent } from '@/types'

jest.mock('@/services/agent-service', () => ({ getAgentThreadMessages: jest.fn(), streamAgentMessage: jest.fn() }))
jest.mock('@/services/preferences-service', () => ({ readRecentThreads: () => [], writeRecentThreads: jest.fn() }))

// eslint-disable-next-line import/first -- the mocks above must register before the store loads
import { applyEvent, useAgentStore } from '../agent-store'

const base = { turnId: 't1', timestamp: '2026-12-10T00:00:00.000Z' }
const question: AgentDisplayMessage = { id: 'local-user-1', role: 'user', content: 'price of apple', createdAt: 'now' }
const placeholder: AgentDisplayMessage = {
  id: 'local-reply-1',
  role: 'assistant',
  content: '',
  createdAt: 'now',
  streaming: true,
  activities: [],
  artifacts: [],
}

function run(events: AgentStreamEvent[]) {
  let messages = [question, placeholder]
  for (const event of events) messages = applyEvent({ messages, userMessageId: question.id }, event).messages
  return messages
}

describe('applyEvent', () => {
  it("streams the reply into Oren's bubble, not the question", () => {
    const serverQuestion: AgentDisplayMessage = { ...question, id: 'server-user-1' }
    const messages = run([
      { ...base, sequence: 0, type: 'turn_started', threadId: 'thread-1', message: serverQuestion },
      { ...base, sequence: 1, type: 'assistant_delta', delta: 'Apple is ' },
      { ...base, sequence: 2, type: 'assistant_delta', delta: 'up today.' },
    ] as AgentStreamEvent[])

    expect(messages).toHaveLength(2)
    // The server's copy, under the local id so the turn is not remounted.
    expect(messages[0]).toEqual({ ...serverQuestion, id: question.id })
    expect(messages[1]).toMatchObject({ role: 'assistant', content: 'Apple is up today.', streaming: true })
  })

  it('finishes the reply with the server copy on turn_completed', () => {
    const final: AgentDisplayMessage = {
      id: 'server-reply-1',
      role: 'assistant',
      content: 'Apple is up today.',
      createdAt: 'now',
    }
    const messages = run([
      { ...base, sequence: 0, type: 'assistant_delta', delta: 'Apple is up today.' },
      { ...base, sequence: 1, type: 'turn_completed', threadId: 'thread-1', message: final },
    ] as AgentStreamEvent[])

    expect(messages[1]).toMatchObject({ content: 'Apple is up today.', streaming: false })
    expect(messages[1].id).not.toBe('server-reply-1')
  })

  it("shows the API's words for each step, never the raw tool name", () => {
    const messages = run([
      {
        ...base,
        sequence: 0,
        type: 'tool_started',
        callId: 'c1',
        toolName: 'listMyStrategies',
        label: 'Listing your strategies',
      },
    ] as AgentStreamEvent[])
    expect(messages[1].activities).toEqual([
      { callId: 'c1', toolName: 'listMyStrategies', label: 'Listing your strategies', status: 'running' },
    ])

    const done = run([
      {
        ...base,
        sequence: 0,
        type: 'tool_started',
        callId: 'c1',
        toolName: 'listMyStrategies',
        label: 'Listing your strategies',
      },
      {
        ...base,
        sequence: 1,
        type: 'tool_completed',
        callId: 'c1',
        toolName: 'listMyStrategies',
        label: 'Listed your strategies',
      },
    ] as AgentStreamEvent[])
    expect(done[1].activities?.[0]).toMatchObject({ status: 'completed', label: 'Listed your strategies' })
  })
})

describe('initialize', () => {
  it("drops the last account's model pick, so a new account uses its own saved model", () => {
    const store = useAgentStore.getState()
    store.initialize('wallet-a')
    store.setModel('claude-opus')
    useAgentStore.getState().initialize('wallet-b')
    expect(useAgentStore.getState().model).toBeUndefined()
  })

  it('keeps the pick when the same account initializes again', () => {
    useAgentStore.getState().initialize('wallet-c')
    useAgentStore.getState().setModel('claude-opus')
    useAgentStore.getState().initialize('wallet-c')
    expect(useAgentStore.getState().model).toBe('claude-opus')
  })
})

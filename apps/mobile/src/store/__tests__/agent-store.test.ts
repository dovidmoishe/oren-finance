import { describe, expect, it, jest } from '@jest/globals'
import type { AgentDisplayMessage, AgentStreamEvent } from '@/types'

jest.mock('@/services/agent-service', () => ({ getAgentThreadMessages: jest.fn(), streamAgentMessage: jest.fn() }))
jest.mock('@/services/preferences-service', () => ({ readRecentThreads: () => [], writeRecentThreads: jest.fn() }))

// eslint-disable-next-line import/first -- the mocks above must register before the store loads
import { applyEvent, useAgentStore } from '../agent-store'
// eslint-disable-next-line import/first -- the mocked module, for its calls
import { getAgentThreadMessages, streamAgentMessage } from '@/services/agent-service'
// eslint-disable-next-line import/first -- loads after the mocks, like the store
import { useComposerDraft } from '../composer-draft-store'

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

describe('tagging an agent', () => {
  const agent = { id: 'run-1', name: 'Trend keeper' }
  const stream = jest.mocked(streamAgentMessage)

  it('sends the agent id with the message and shows the tag on the question and the reply', async () => {
    stream.mockResolvedValueOnce(undefined)
    useAgentStore.getState().initialize('wallet-1')
    useAgentStore.getState().newChat()
    await useAgentStore.getState().send('Why did you sell?', undefined, agent)

    expect(stream.mock.calls[0][0]).toMatchObject({ message: 'Why did you sell?', agentId: 'run-1' })
    const [question, reply] = useAgentStore.getState().messages
    expect(question).toMatchObject({ role: 'user', agent })
    expect(reply).toMatchObject({ role: 'assistant', agent })
  })

  it('asks the same agent again on retry', async () => {
    stream.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined)
    useAgentStore.getState().newChat()
    await useAgentStore.getState().send('How are you doing?', undefined, agent)
    await useAgentStore.getState().retry()

    expect(stream.mock.calls.at(-1)?.[0]).toMatchObject({ agentId: 'run-1' })
  })

  it('sends no agent id to Oren when nothing is tagged', async () => {
    stream.mockResolvedValueOnce(undefined)
    useAgentStore.getState().newChat()
    await useAgentStore.getState().send('Hello')
    expect(stream.mock.calls.at(-1)?.[0].agentId).toBeUndefined()
    expect(useAgentStore.getState().messages[0].agent).toBeUndefined()
  })

  it("keeps the answering agent from the server's finished reply", () => {
    const final: AgentDisplayMessage = {
      id: 'server-reply-1',
      role: 'assistant',
      content: 'I sold QQQ because it closed below its 200-day average.',
      createdAt: 'now',
      agent,
    }
    const messages = run([{ ...base, sequence: 0, type: 'turn_completed', threadId: 'thread-1', message: final }])
    expect(messages[1].agent).toEqual(agent)
  })
})

describe('the tag in the composer', () => {
  const agent = { id: 'run-1', name: 'Trend keeper' }

  it('stays after a message is sent, so the next one goes to the same agent', async () => {
    jest.mocked(streamAgentMessage).mockResolvedValue(undefined)
    useAgentStore.getState().initialize('wallet-1')
    useAgentStore.getState().newChat()
    useComposerDraft.getState().tag(agent)

    await useAgentStore.getState().send('Why did you sell?', undefined, useComposerDraft.getState().tagged ?? undefined)
    expect(useComposerDraft.getState().tagged).toEqual(agent)
    await useAgentStore
      .getState()
      .send('And when do you buy back?', undefined, useComposerDraft.getState().tagged ?? undefined)
    expect(jest.mocked(streamAgentMessage).mock.calls.at(-1)?.[0]).toMatchObject({ agentId: 'run-1' })
  })

  it('clears when the user removes it', () => {
    useComposerDraft.getState().tag(agent)
    useComposerDraft.getState().tag(null)
    expect(useComposerDraft.getState().tagged).toBeNull()
  })

  it('clears on a new chat or another thread', async () => {
    useComposerDraft.getState().tag(agent)
    useAgentStore.getState().newChat()
    expect(useComposerDraft.getState().tagged).toBeNull()

    jest.mocked(getAgentThreadMessages).mockResolvedValueOnce(undefined)
    useComposerDraft.getState().tag(agent)
    await useAgentStore.getState().openThread('thread-2')
    expect(useComposerDraft.getState().tagged).toBeNull()
  })

  it('keeps the agent from "Ask {name}", which starts a new chat first', () => {
    useAgentStore.getState().newChat()
    useComposerDraft.getState().start('', agent)
    expect(useComposerDraft.getState()).toMatchObject({ draft: '', tagged: agent })
  })
})

describe('sendFromChat', () => {
  const agent = { id: 'run-1', name: 'Trend keeper' }

  it('sends a follow-up suggestion to the agent shown in the chip', async () => {
    jest.mocked(streamAgentMessage).mockResolvedValue(undefined)
    useAgentStore.getState().initialize('wallet-1')
    useAgentStore.getState().newChat()
    useComposerDraft.getState().tag(agent)

    await useAgentStore.getState().sendFromChat('Set alerts on my biggest holdings')
    expect(jest.mocked(streamAgentMessage).mock.calls.at(-1)?.[0]).toMatchObject({
      message: 'Set alerts on my biggest holdings',
      agentId: 'run-1',
    })
    expect(useAgentStore.getState().messages[0].agent).toEqual(agent)
  })

  it('goes to Oren when no agent is tagged', async () => {
    useAgentStore.getState().newChat()
    await useAgentStore.getState().sendFromChat('What is moving today?')
    expect(jest.mocked(streamAgentMessage).mock.calls.at(-1)?.[0].agentId).toBeUndefined()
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

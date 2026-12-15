import { describe, expect, it } from '@jest/globals'
import { replyStatus, THINKING } from '../chat-turns'
import type { AgentDisplayMessage, AgentToolActivity } from '@/types'

const reply = (patch: Partial<AgentDisplayMessage>): AgentDisplayMessage => ({
  id: 'r',
  role: 'assistant',
  content: '',
  createdAt: '2026-12-12T10:00:00.000Z',
  streaming: true,
  ...patch,
})
const step = (status: AgentToolActivity['status'], label?: string): AgentToolActivity => ({
  callId: `${status}-${label}`,
  toolName: 'get_portfolio',
  label,
  status,
})

describe('replyStatus', () => {
  // Fails if the first moment of a reply shows nothing, or an empty bubble, instead of "Thinking".
  it('says Thinking before any step or words arrive, and again after a step finishes', () => {
    expect(replyStatus(reply({}))).toBe(THINKING)
    expect(replyStatus(reply({ activities: [step('completed', 'Reading your portfolio')] }))).toBe(THINKING)
  })

  // Fails if a finished step keeps shimmering while another one runs.
  it('names the step that is running, not one that already finished', () => {
    const activities = [step('completed', 'Reading your portfolio'), step('running', 'Checking prices')]
    expect(replyStatus(reply({ activities }))).toBe('Checking prices')
    expect(replyStatus(reply({ content: 'Here is', activities }))).toBe('Checking prices')
    expect(replyStatus(reply({ activities: [step('running')] }))).toBe('Working on it')
  })

  // Fails if the line lingers once words stream in between steps, or after the reply ends.
  it('goes quiet while words stream and once the reply is done', () => {
    expect(replyStatus(reply({ content: 'Here is' }))).toBeUndefined()
    expect(replyStatus(reply({ streaming: false }))).toBeUndefined()
  })
})

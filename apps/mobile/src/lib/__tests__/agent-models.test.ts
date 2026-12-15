import { describe, expect, it } from '@jest/globals'
import { currentModel, isOffered, parseAgentModels } from '../agent-models'

const response = {
  models: [
    { id: 'fast', label: 'Fast', provider: 'openai', providerName: 'OpenAI', weight: 1, canAuthor: false },
    { id: 'claude-opus', label: 'Claude Opus', provider: 'anthropic', providerName: 'Anthropic', weight: 6, canAuthor: true },
  ],
  selected: 'claude-opus',
  defaultModel: 'fast',
  allowance: { limit: 50, used: 8, remaining: 42, resetsAt: null },
}

describe('parseAgentModels', () => {
  it('keeps a well-formed response', () => {
    expect(parseAgentModels(response)).toEqual(response)
  })

  it('reads a missing allowance as none', () => {
    const { allowance: _, ...withoutAllowance } = response
    expect(parseAgentModels(withoutAllowance).allowance).toBeNull()
  })

  it('keeps a model from a provider this build has never heard of', () => {
    const newer = { ...response, models: [{ ...response.models[0], provider: 'acme', providerName: 'Acme' }] }
    expect(parseAgentModels(newer).models[0]).toMatchObject({ provider: 'acme', providerName: 'Acme' })
  })

  it('refuses a model without a provider', () => {
    const bad = { ...response, models: [{ ...response.models[0], provider: '' }] }
    expect(() => parseAgentModels(bad)).toThrow('Unexpected chat model')
  })

  it('refuses a negative allowance', () => {
    expect(() => parseAgentModels({ ...response, allowance: { ...response.allowance, remaining: -1 } })).toThrow()
  })
})

describe('currentModel', () => {
  const data = parseAgentModels(response)

  it("shows this session's pick over the saved choice", () => {
    expect(currentModel(data, 'fast')?.id).toBe('fast')
  })

  it('falls back to the saved choice when nothing is picked', () => {
    expect(currentModel(data, undefined)?.id).toBe('claude-opus')
  })

  it('falls back to the saved choice when the pick was switched off', () => {
    expect(isOffered(data, 'gpt-5.5')).toBe(false)
    expect(currentModel(data, 'gpt-5.5')?.id).toBe('claude-opus')
  })

  it('falls back to the first model when the saved choice is gone too', () => {
    expect(currentModel({ ...data, selected: 'retired' }, undefined)?.id).toBe('fast')
  })
})

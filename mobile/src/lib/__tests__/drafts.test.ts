import { describe, expect, it } from '@jest/globals'
import { draftOutdated, reconcileDraft, sameValue } from '../drafts'

const before = { lookback: 200, band: 1 }
const applied = { band: 1, lookback: 150 }

describe('reconcileDraft', () => {
  it('follows a change saved elsewhere when the draft is untouched', () => {
    // A finding applied from Needs you: the form must show the new value, not keep the old one.
    const next = reconcileDraft({ draft: before, base: before }, applied)
    expect(next).toEqual({ draft: applied, base: applied })
    expect(draftOutdated(next, applied)).toBe(false)
  })

  it('keeps the user’s own edits and says they sit on an older value', () => {
    const edited = { lookback: 250, band: 1 }
    const state = { draft: edited, base: before }
    const next = reconcileDraft(state, applied)
    expect(next).toBe(state)
    expect(draftOutdated(next, applied)).toBe(true)
  })

  it('leaves the draft alone while the saved value is the same, whatever the key order', () => {
    const state = { draft: { lookback: 250, band: 1 }, base: before }
    expect(reconcileDraft(state, { band: 1, lookback: 200 })).toBe(state)
    expect(draftOutdated(state, { band: 1, lookback: 200 })).toBe(false)
  })
})

describe('sameValue', () => {
  it('compares nested documents by value', () => {
    expect(sameValue({ a: [1, { b: 2 }], c: null }, { c: null, a: [1, { b: 2 }] })).toBe(true)
    expect(sameValue({ a: [1, 2] }, { a: [2, 1] })).toBe(false)
    expect(sameValue({ a: 1, b: undefined }, { a: 1 })).toBe(true)
  })
})

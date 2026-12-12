import { describe, expect, it } from '@jest/globals'
import { holdOpenDetails } from '../reply-details'

describe('holdOpenDetails', () => {
  it('keeps a closed details fence for the parser to fold', () => {
    const reply = 'NVIDIA is in a downtrend.\n\n:::details\nRegime: Downtrend (daily)\n:::\n\nWant a quote?'
    expect(holdOpenDetails(reply)).toBe(reply)
  })

  it('holds back a fence that is still streaming in', () => {
    expect(holdOpenDetails('Momentum looks washed out.\n\n:::details\nRegime: Down')).toBe('Momentum looks washed out.')
  })

  it('holds back only the last fence when an earlier one closed', () => {
    const reply = 'A\n\n:::details\nx\n:::\n\nB\n\n:::details\ny'
    expect(holdOpenDetails(reply)).toBe('A\n\n:::details\nx\n:::\n\nB')
  })

  it('leaves a reply without fences alone', () => {
    expect(holdOpenDetails('Apple is up **2%** today.')).toBe('Apple is up **2%** today.')
  })
})

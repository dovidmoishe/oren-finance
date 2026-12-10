import { describe, expect, it } from '@jest/globals'
import { splitReplyDetails } from '../reply-details'

describe('splitReplyDetails', () => {
  it('folds a closed details fence out of the reply', () => {
    const reply =
      'NVIDIA is in a downtrend.\n\n:::details\nRegime: Downtrend (daily)\nDaily RSI14: 26.04\n:::\n\nWant a quote?'
    expect(splitReplyDetails(reply)).toEqual({
      text: 'NVIDIA is in a downtrend.\n\nWant a quote?',
      details: ['Regime: Downtrend (daily)', 'Daily RSI14: 26.04'],
    })
  })

  it('holds back a fence that is still streaming in', () => {
    expect(splitReplyDetails('Momentum looks washed out.\n\n:::details\nRegime: Down')).toEqual({
      text: 'Momentum looks washed out.',
      details: [],
    })
  })

  it('leaves a reply without fences alone', () => {
    expect(splitReplyDetails('Apple is up **2%** today.')).toEqual({ text: 'Apple is up **2%** today.', details: [] })
  })
})

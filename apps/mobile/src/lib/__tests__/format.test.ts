import { describe, expect, it } from '@jest/globals'
import { splitUsd } from '../format'

describe('splitUsd', () => {
  it('splits dollars from cents', () => {
    expect(splitUsd(23531)).toEqual({ whole: '$23,531', cents: '.00' })
    expect(splitUsd(350.2)).toEqual({ whole: '$350', cents: '.20' })
    expect(splitUsd(-12.5)).toEqual({ whole: '-$12', cents: '.50' })
  })

  it('keeps unknown and tiny amounts whole', () => {
    expect(splitUsd(undefined)).toEqual({ whole: '—', cents: '' })
    expect(splitUsd(Number.NaN)).toEqual({ whole: '—', cents: '' })
    expect(splitUsd(0.004)).toEqual({ whole: '<$0.01', cents: '' })
  })
})

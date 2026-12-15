import { describe, expect, it } from '@jest/globals'
import { shimmerGlow, shimmerHead } from '../shimmer'

describe('shimmer', () => {
  it('glows fully at the band centre and fades to nothing at its edge', () => {
    expect(shimmerGlow(5, 5, 4)).toBe(1)
    expect(shimmerGlow(7, 5, 4)).toBeCloseTo(0.5)
    expect(shimmerGlow(9, 5, 4)).toBe(0)
    expect(shimmerGlow(1, 5, 4)).toBe(0)
  })

  it('starts and ends the sweep with every letter dark', () => {
    const letters = 12
    for (const progress of [0, 1]) {
      const head = shimmerHead(progress, letters, 4)
      for (let i = 0; i < letters; i++) expect(shimmerGlow(i, head, 4)).toBe(0)
    }
  })
})

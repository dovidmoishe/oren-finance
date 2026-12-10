import { describe, expect, it } from '@jest/globals'
import { boxShadow, buttonSurface, mixWithWhite } from '../button-surface'

const light = { ink: '#111111', panel: '#ffffff', borderStrong: '#dcdcd7', danger: '#d3343b', dark: false }

describe('buttonSurface', () => {
  it('shades the ink button from a lighter top down to the ink, with a pale top edge', () => {
    const surface = buttonSurface('primary', light)
    expect(surface.shade).toEqual({ top: mixWithWhite('#111111', 0.14), bottom: '#111111' })
    expect(boxShadow(surface.shadows)).toBe(
      'inset 0px 1px 0px 0px rgba(255,255,255,0.14), 0px 0px 0px 1px #111111, 0px 1px 2px 0px rgba(23,23,23,0.4), 0px 6px 12px -4px rgba(23,23,23,0.45)',
    )
  })

  it('raises the white button with a hairline ring, and a strong border ring in dark mode', () => {
    expect(buttonSurface('secondary', light)).toMatchObject({ fill: '#ffffff' })
    expect(boxShadow(buttonSurface('secondary', { ...light, dark: true }).shadows)).toContain(
      '0px 0px 0px 0.5px #dcdcd7',
    )
  })

  it('leaves the ghost button bare', () => {
    expect(buttonSurface('ghost', light)).toEqual({ shadows: [] })
  })
})

describe('mixWithWhite', () => {
  it('moves each channel toward white by the share', () => {
    expect(mixWithWhite('#000000', 0.5)).toBe('#808080')
    expect(mixWithWhite('#fff', 0.3)).toBe('#ffffff')
  })

  it('refuses colors it cannot read', () => {
    expect(() => mixWithWhite('rgb(0,0,0)', 0.1)).toThrow('Expected a #rrggbb color')
  })
})

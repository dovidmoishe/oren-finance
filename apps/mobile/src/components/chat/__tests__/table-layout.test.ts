import { describe, expect, it } from '@jest/globals'
import { columnWidths, tableShape } from '../table-layout'

describe('columnWidths', () => {
  it('sizes each column from its longest cell', () => {
    const [ticker, price] = columnWidths(
      ['Ticker', 'Price'],
      [
        ['NVDA', '$133.74'],
        ['AAPL', '$349.44'],
      ],
    )
    expect(price).toBeGreaterThan(ticker)
  })

  it('keeps short columns readable and long ones bounded', () => {
    expect(columnWidths(['A'], [['x']])).toEqual([56])
    expect(columnWidths(['Note'], [['x'.repeat(200)]])).toEqual([200])
  })

  it('treats a missing cell as empty', () => {
    expect(columnWidths(['Ticker', 'Price'], [['NVDA']])).toHaveLength(2)
  })
})

describe('tableShape', () => {
  it('keeps a compact table as a grid', () => {
    expect(tableShape(['Ticker', 'Price', 'Today'], [['NVDA', '$133.74', '+2.6%']])).toBe('grid')
  })

  it('stacks a table with sentences in its cells', () => {
    const row = ['Business', 'Designs GPUs and systems sold to cloud providers and governments']
    expect(tableShape(['Item', 'NVIDIA'], [row])).toBe('stacked')
  })

  it('stacks a table with too many columns for a phone', () => {
    expect(tableShape(['A', 'B', 'C', 'D', 'E'], [['1', '2', '3', '4', '5']])).toBe('stacked')
  })
})

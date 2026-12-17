import { describe, expect, it } from '@jest/globals'
import { marketDataCredit } from '../coingecko'

describe('marketDataCredit', () => {
  // Catches a credit that drifts from CoinGecko's attribution guide: an unlisted phrasing or a missing coingecko.com link.
  it('credits CoinGecko data with a guide phrasing linked to coingecko.com', () => {
    for (const source of ['CoinGecko', 'coingecko-pro', undefined]) {
      const credit = marketDataCredit(source)
      expect(credit.kind).toBe('coingecko')
      if (credit.kind !== 'coingecko') return
      expect(credit.lead + credit.name).toBe('Price data by CoinGecko')
      expect(new URL(credit.url).hostname).toBe('www.coingecko.com')
    }
  })

  // Catches crediting CoinGecko for data it did not supply, which the guide forbids.
  it('never credits CoinGecko for demo or other sources', () => {
    expect(marketDataCredit('Demo data')).toEqual({ kind: 'plain', text: 'Demo data' })
    expect(marketDataCredit('Birdeye')).toEqual({ kind: 'plain', text: 'Data from Birdeye' })
  })
})

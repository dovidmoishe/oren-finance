import { describe, expect, it } from '@jest/globals'
import type { QuoteResponse } from '@/types'
import { intentFromQuote, secondsLeft } from '../quote'

const quote = (over: Partial<QuoteResponse>): QuoteResponse => ({
  id: 'q1',
  assetId: 'nvidia',
  ticker: 'NVDA',
  side: 'buy',
  variant: { mint: 'nvdax-mint', symbol: 'NVDAx', name: 'NVIDIA xStock', tradable: true },
  inputMint: 'usdc-mint',
  outputMint: 'nvdax-mint',
  inputSymbol: 'USDC',
  outputSymbol: 'NVDAx',
  inputAmount: 1,
  outputAmount: 0.007866,
  estimatedPriceUsd: 127.13,
  amountUsd: 1,
  priceImpactPercent: 0,
  slippageBps: 50,
  provider: 'jupiter',
  expiresAt: '2026-12-10T22:33:07.000Z',
  quotedAt: '2026-12-10T22:32:07.000Z',
  ...over,
})

describe('intentFromQuote', () => {
  it('re-quotes a buy by its dollar amount into the same token', () => {
    expect(intentFromQuote(quote({}))).toEqual({
      side: 'buy',
      assetId: 'nvidia',
      ticker: 'NVDA',
      amountUsd: 1,
      preferredMint: 'nvdax-mint',
      slippageBps: 50,
    })
  })

  it('re-quotes a sell by its token amount from the same token', () => {
    const sell = quote({ side: 'sell', inputMint: 'nvdax-mint', outputMint: 'usdc-mint', inputAmount: 0.01 })
    expect(intentFromQuote(sell)).toMatchObject({ side: 'sell', amount: 0.01, preferredMint: 'nvdax-mint' })
    expect(intentFromQuote(sell)).not.toHaveProperty('amountUsd')
  })
})

describe('secondsLeft', () => {
  it('counts down to the expiry and stops at zero', () => {
    const q = quote({})
    expect(secondsLeft(q, Date.parse('2026-12-10T22:32:37.000Z'))).toBe(30)
    expect(secondsLeft(q, Date.parse('2026-12-10T22:40:00.000Z'))).toBe(0)
  })
})

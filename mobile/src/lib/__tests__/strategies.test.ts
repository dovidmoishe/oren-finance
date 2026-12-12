import { describe, expect, it } from '@jest/globals'
import {
  changePct,
  checkReading,
  costsLastYear,
  describeTargets,
  draftStages,
  initialParams,
  limitErrors,
  microUsd,
  paramErrors,
  seriesPaths,
  stepParam,
} from '../strategies'
import type { ParamSchema, RunLimitsDoc } from '@/types/strategies'

const schema: ParamSchema = {
  lookback: { type: 'integer', label: 'Days to look back', min: 20, max: 300, default: 200, step: 10 },
  band: { type: 'number', label: 'Band', min: 0, max: 5, default: 1 },
  asset: { type: 'asset', label: 'Asset', default: 'QQQ' },
}

const limits: RunLimitsDoc = {
  version: 1,
  allowedAssets: ['QQQ'],
  maxPositionPct: 100,
  maxOrderUsd: 10_000,
  maxDrawdownPct: 25,
  maxDailyLossPct: null,
  maxCostPctPerYear: 1,
  maxRoundTripBps: 50,
}

describe('microUsd', () => {
  it('turns micro-USDC strings into dollars', () => {
    expect(microUsd('10000000000')).toBe(10_000)
    expect(microUsd('1234567')).toBeCloseTo(1.234567)
    expect(microUsd('-500000')).toBe(-0.5)
  })

  it('refuses anything that is not an integer string', () => {
    expect(microUsd('1.5')).toBeUndefined()
    expect(microUsd('')).toBeUndefined()
  })
})

describe('changePct', () => {
  it('is null when either side is unknown, never zero', () => {
    expect(changePct(null, 100)).toBeNull()
    expect(changePct(110, null)).toBeNull()
    expect(changePct(110, 100)).toBeCloseTo(10)
  })
})

describe('checkReading', () => {
  it('reads a value against its threshold', () => {
    expect(checkReading({ id: 'a', label: 'Trend', value: 12.345, threshold: 10, pass: true })).toBe('12.35 vs 10')
    expect(checkReading({ id: 'a', label: 'Trend', value: 3, threshold: null, pass: true })).toBe('3')
    expect(checkReading({ id: 'a', label: 'Trend', value: null, threshold: 10, pass: false })).toBeNull()
  })
})

describe('costsLastYear', () => {
  it('counts only the last 12 months', () => {
    const now = Date.parse('2026-12-10T00:00:00Z')
    const book = {
      cashUsdcRaw: '0',
      positions: {},
      peakUsd: 0,
      previousCloseUsd: null,
      markDay: null,
      lastMarkUsd: null,
      lastMarkAt: null,
      costs: [
        { at: '2026-11-01T00:00:00Z', usd: 2 },
        { at: '2025-06-01T00:00:00Z', usd: 5 },
      ],
    }
    expect(costsLastYear(book, now)).toBe(2)
    expect(costsLastYear(null, now)).toBe(0)
  })
})

describe('paramErrors', () => {
  it('flags values outside the range and fractions in whole-number settings', () => {
    expect(paramErrors(schema, { lookback: 200, band: 1, asset: 'QQQ' })).toEqual([])
    expect(paramErrors(schema, { lookback: 10, band: 1 })).toEqual(['Days to look back must be between 20 and 300'])
    expect(paramErrors(schema, { lookback: 25.5, band: 1 })).toEqual(['Days to look back must be a whole number'])
  })
})

describe('limitErrors', () => {
  it('checks each limit against the server bounds', () => {
    expect(limitErrors(limits, 2)).toEqual([])
    expect(limitErrors({ ...limits, maxDrawdownPct: 95, maxCostPctPerYear: 3 }, 2)).toEqual([
      'Trading costs allowed a year must be between 0.1 and 2',
      'The fall from the peak must be between 2 and 90',
    ])
  })
})

describe('initialParams and stepParam', () => {
  it('starts from given values, then defaults', () => {
    expect(initialParams(schema, { lookback: 100 })).toEqual({ lookback: 100, band: 1, asset: 'QQQ' })
  })

  it('steps within the range', () => {
    expect(stepParam({ type: 'integer', min: 20, max: 300, step: 10 }, 295, 1)).toBe(300)
    expect(stepParam({ type: 'integer', min: 20, max: 300, step: 10 }, 20, -1)).toBe(20)
    expect(stepParam({ type: 'number', min: 0, max: 5 }, 1, 1)).toBe(1.25)
  })
})

describe('describeTargets', () => {
  it('lists weights largest first and calls an empty book cash', () => {
    expect(describeTargets({ SPY: 0.4, QQQ: 0.6 })).toBe('QQQ 60% · SPY 40%')
    expect(describeTargets({ QQQ: 0 })).toBeNull()
  })
})

describe('seriesPaths', () => {
  it('draws every series on one shared scale', () => {
    const [up, flat] = seriesPaths(
      [
        [100, 110],
        [100, 100],
      ],
      100,
      52,
      6,
    )
    expect(up).toBe('M0.0,46.0 L100.0,6.0')
    expect(flat).toBe('M0.0,46.0 L100.0,46.0')
  })

  it('returns empty paths with nothing to draw', () => {
    expect(seriesPaths([[]], 100, 50)).toEqual([''])
  })
})

describe('draftStages', () => {
  it('marks stages before the current one done', () => {
    expect(draftStages('testing').map((s) => s.state)).toEqual(['done', 'active', 'waiting'])
    expect(draftStages('fixing').map((s) => s.state)).toEqual(['done', 'active', 'waiting'])
  })

  it('waits on everything while queued and finishes everything when done', () => {
    expect(draftStages(undefined).map((s) => s.state)).toEqual(['waiting', 'waiting', 'waiting'])
    expect(draftStages('done').map((s) => s.state)).toEqual(['done', 'done', 'done'])
  })
})

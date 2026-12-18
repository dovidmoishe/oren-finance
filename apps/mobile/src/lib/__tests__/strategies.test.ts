import { describe, expect, it } from '@jest/globals'
import { playbookErrors, playbookLimits } from '../playbook'
import {
  changePct,
  checkReading,
  currentLimits,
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

describe('currentLimits', () => {
  // Runs saved with the trading-cost budget still carry it; saving their limits must not send it back.
  it('drops the retired trading-cost budget from stored limits', () => {
    expect(currentLimits({ ...limits, maxCostPctPerYear: 1 })).toEqual(limits)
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
    expect(limitErrors(limits)).toEqual([])
    expect(limitErrors({ ...limits, maxDrawdownPct: 95, maxRoundTripBps: 600 })).toEqual([
      'The fall from the peak must be between 2 and 90',
      'The widest spread must be between 0.1% and 5% in steps of 0.01%',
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

describe('playbook setup', () => {
  const valid = { startErrors: [], testErrors: [] }

  it('starts and tests current defaults and drops a stale annual budget when reusing tested assets', () => {
    const legacy = { ...limits, maxCostPctPerYear: 3 }
    const replay = playbookLimits(legacy, ['SPY'])
    expect(replay).toEqual({ ...limits, allowedAssets: ['SPY'] })
    for (const setup of [playbookLimits(limits), replay])
      expect(playbookErrors(schema, {}, setup, 'Volatile Momentum Guard')).toEqual(valid)
  })

  it('keeps history available while the user fixes a run limit or name', () => {
    const invalid = { ...limits, maxRoundTripBps: 50.5 }
    const issues = playbookErrors(schema, {}, invalid, 'A'.repeat(41))
    expect(issues.testErrors).toEqual([])
    expect(issues.startErrors).toEqual([expect.stringContaining('Open Limits'), expect.stringContaining('name')])
    expect(playbookErrors(schema, {}, { ...invalid, maxRoundTripBps: 50 }, 'Guard')).toEqual(valid)
  })

  it('blocks both actions for invalid strategy settings', () => {
    const issues = playbookErrors(schema, { lookback: 1 }, limits, 'Guard')
    expect(issues.testErrors).toEqual([expect.stringContaining('Open Settings')])
    expect(issues.startErrors).toEqual(issues.testErrors)
  })
})

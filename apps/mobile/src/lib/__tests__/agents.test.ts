import { describe, expect, it } from '@jest/globals'
import {
  AGENT_PALETTES,
  agentLine,
  agentPalette,
  agentNameError,
  cleanAgentName,
  holdingPhrase,
  matchAgents,
  mentionQuery,
  monogram,
  needsYouLabel,
  needsYouLine,
  normalizeRunSummary,
  nowSentences,
  parseAgentTag,
  parseFinding,
  parseFindings,
  proposalLines,
  retestId,
  rosterSummary,
  splitAgents,
  stripMention,
  taggableAgents,
} from '../agents'
import type { StrategyRunSummary, StrategyRunView } from '@/types/strategies'

const summary = (over: Partial<StrategyRunSummary>): StrategyRunSummary => ({
  id: 'r',
  versionId: 'v',
  name: 'Trend keeper',
  strategyName: 'QQQ trend',
  openFindings: 0,
  latest: null,
  version: 1,
  mode: 'paper',
  priceMode: 'stock',
  assets: ['QQQ'],
  status: 'running',
  holdReasons: [],
  valueUsd: 10_000,
  startingUsd: 10_000,
  lastDecisionAt: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  ...over,
})

describe('agent list', () => {
  it('puts agents still working first, newest first, and ended ones apart', () => {
    const runs = [
      summary({ id: 'old', createdAt: '2026-11-01T00:00:00.000Z' }),
      summary({ id: 'gone', status: 'ended', createdAt: '2026-12-05T00:00:00.000Z' }),
      summary({ id: 'paused', status: 'held', createdAt: '2026-12-03T00:00:00.000Z' }),
    ]
    const { active, ended } = splitAgents(runs)
    expect(active.map((r) => r.id)).toEqual(['paused', 'old'])
    expect(ended.map((r) => r.id)).toEqual(['gone'])
  })

  it('offers only agents that have not ended for tagging', () => {
    const runs = [summary({ id: 'a', name: 'Alpha' }), summary({ id: 'b', name: 'Beta', status: 'ended' })]
    expect(taggableAgents(runs)).toEqual([{ id: 'a', name: 'Alpha' }])
    expect(taggableAgents(undefined)).toEqual([])
  })

  it('shows the latest explanation, else the hold reason, else that it waits', () => {
    const latest = { type: 'fill' as const, explanation: 'Bought QQQ: it closed above its 200-day average.', at: 'x' }
    expect(agentLine(summary({ latest, holdReasons: ['Paused by you'] }))).toBe(latest.explanation)
    expect(agentLine(summary({ holdReasons: ['Paused by you'] }))).toBe('Paused by you')
    expect(agentLine(summary({}))).toBe('Waiting for its first check')
  })

  it('labels open findings and draws a monogram from the name', () => {
    expect(needsYouLabel(2)).toBe('Needs you · 2')
    expect(monogram('  trend keeper')).toBe('T')
    expect(monogram('')).toBe('?')
  })
})

describe('normalizeRunSummary', () => {
  it('reads the agent fields when the API sends them', () => {
    const run = summary({
      openFindings: 3,
      latest: { type: 'skip', explanation: 'Skipped: the market was closed.', at: '2026-12-10T21:00:00Z' },
    })
    expect(normalizeRunSummary(run)).toEqual(run)
  })

  it('falls back safely for an older API or a malformed field', () => {
    const older = { ...summary({}), name: 'QQQ trend' } as Record<string, unknown>
    delete older.strategyName
    delete older.openFindings
    older.latest = { type: 'fill' }
    // An older API's payload, typed as the current one the way the client receives it.
    const run = normalizeRunSummary(older as unknown as StrategyRunSummary)
    expect(run).toMatchObject({ name: 'QQQ trend', strategyName: 'QQQ trend', openFindings: 0, latest: null })
  })

  it('never shows a negative count', () => {
    expect(normalizeRunSummary(summary({ openFindings: -1 })).openFindings).toBe(0)
  })
})

describe('parseAgentTag', () => {
  it('keeps a well-formed tag and drops anything else', () => {
    expect(parseAgentTag({ id: 'run-1', name: 'Trend keeper', extra: 1 })).toEqual({
      id: 'run-1',
      name: 'Trend keeper',
    })
    expect(parseAgentTag(undefined)).toBeUndefined()
    expect(parseAgentTag({ id: 'run-1' })).toBeUndefined()
    expect(parseAgentTag({ id: '', name: 'x' })).toBeUndefined()
    expect(parseAgentTag('run-1')).toBeUndefined()
  })
})

describe('mentions', () => {
  const agents = [
    { id: '1', name: 'Steady' },
    { id: '2', name: 'Trend keeper' },
    { id: '3', name: 'Keeper of cash' },
  ]

  it('finds the name being typed after an @ at the end', () => {
    expect(mentionQuery('@')).toBe('')
    expect(mentionQuery('hey @tre')).toBe('tre')
    expect(mentionQuery('email@example')).toBeNull()
    expect(mentionQuery('@trend done')).toBeNull()
    expect(mentionQuery('no mention')).toBeNull()
  })

  it('drops the typed @name once an agent is picked', () => {
    expect(stripMention('why did you sell @tre')).toBe('why did you sell ')
    expect(stripMention('@')).toBe('')
    expect(stripMention('no mention')).toBe('no mention')
  })

  it('lists names that start with the query before ones that contain it', () => {
    expect(matchAgents(agents, 'kee').map((a) => a.id)).toEqual(['3', '2'])
    expect(matchAgents(agents, '')).toEqual(agents)
    expect(matchAgents(agents, 'zzz')).toEqual([])
  })
})

describe('agent names', () => {
  it('trims, collapses spaces and checks the 40 character limit', () => {
    expect(cleanAgentName('  Trend   keeper ')).toBe('Trend keeper')
    expect(agentNameError('x'.repeat(40))).toBeNull()
    expect(agentNameError(` ${'x'.repeat(40)} `)).toBeNull()
    expect(agentNameError('x'.repeat(41))).toBe('Keep the name to 40 characters')
  })
})

describe('nowSentences', () => {
  const when = (iso: string) => `[${iso}]`
  const run = (over: Partial<StrategyRunView>) =>
    ({
      status: 'running',
      decision: { at: 'x', targets: { QQQ: 0.6 }, checks: [] },
      nextAt: 'next',
      endedAt: null,
      ...over,
    }) as Pick<StrategyRunView, 'status' | 'decision' | 'nextAt' | 'endedAt'>

  it('says what it targets and when it checks next', () => {
    expect(nowSentences(run({}), when)).toEqual(['It targets 60% QQQ and 40% cash.', 'Next check [next].'])
  })

  it('covers cash, paused, ended and not yet checked', () => {
    expect(nowSentences(run({ decision: { at: 'x', targets: {}, checks: [], inputs: null } }), when)[0]).toBe('It is all in cash.')
    expect(nowSentences(run({ status: 'held' }), when)[1]).toMatch(/paused/)
    expect(nowSentences(run({ status: 'ended', endedAt: 'end' }), when)).toEqual([
      'It ended holding 60% QQQ and 40% cash.',
      'It ended on [end].',
    ])
    expect(nowSentences(run({ decision: null, nextAt: null }), when)).toEqual(['It has not made its first check yet.'])
  })

  it('joins several holdings plainly', () => {
    expect(holdingPhrase({ SPY: 0.3, QQQ: 0.7 })).toBe('70% QQQ and 30% SPY')
    expect(holdingPhrase({ SPY: 0.5, QQQ: 0.3 })).toBe('50% SPY, 30% QQQ and 20% cash')
    expect(holdingPhrase({ QQQ: 0 })).toBeNull()
  })
})

describe('findings', () => {
  const raw = {
    id: 'f1',
    kind: 'drift',
    status: 'open',
    facts: { testId: 't9', drop: 12.5, nested: { no: true } },
    note: 'Its retest fell short of the original.',
    noteModel: 'template',
    proposal: {
      runId: 'r',
      params: [{ name: 'lookback', label: 'Days to look back', from: 200, to: 150 }, { bad: true }],
      limits: { from: ['Stop at: −20%', 'Max order: $1,000'], to: ['Stop at: −15%', 'Max order: $1,000'] },
      reason: 'A shorter window kept it closer to the trend.',
    },
    openedAt: '2026-12-10T21:00:00Z',
    seenAt: '2026-12-10T21:00:00Z',
  }

  it('parses a list and drops what it does not show', () => {
    const [finding] = parseFindings({ findings: [raw] })
    expect(finding.facts).toEqual({ testId: 't9', drop: 12.5 })
    expect(finding.proposal?.params).toHaveLength(1)
    expect(retestId(finding)).toBe('t9')
    if (!finding.proposal) throw new Error('expected a proposal')
    expect(proposalLines(finding.proposal)).toEqual(['Days to look back: 200 → 150', 'Stop at: −20% → −15%'])
  })

  it('rejects a response of the wrong shape', () => {
    expect(() => parseFindings({ items: [] })).toThrow()
    expect(() => parseFindings({ findings: [{ ...raw, status: 'weird' }] })).toThrow()
    expect(() => parseFinding({ finding: { id: 'f1' } })).toThrow()
  })

  it('reads one finding after it is applied or dismissed', () => {
    expect(parseFinding({ finding: { ...raw, status: 'dismissed', proposal: null } })).toMatchObject({
      id: 'f1',
      status: 'dismissed',
      proposal: null,
    })
  })
})

describe('agents home', () => {
  // Catches a face that changes between renders or with a rename, and a hash that leaves palettes unused.
  it('gives each agent one stable palette from its id, spread across the set', () => {
    expect(agentPalette('run-1')).toBe(agentPalette('run-1'))
    const used = new Set(Array.from({ length: 24 }, (_, i) => agentPalette(`run-${i}`)))
    expect(used.size).toBe(AGENT_PALETTES.length)
  })

  // Catches "0 paused" in the summary, or a summary shown with nothing working.
  it('summarises working agents and leaves out empty counts', () => {
    expect(rosterSummary([{ status: 'running' }, { status: 'running' }, { status: 'held' }])).toBe(
      '2 running · 1 paused',
    )
    expect(rosterSummary([{ status: 'held' }])).toBe('1 paused')
    expect(rosterSummary([])).toBeNull()
  })

  // Catches "1 things" or "2 thing" on the Needs you strip.
  it('counts what needs you in words', () => {
    expect(needsYouLine('Pine', 1)).toBe('Pine has 1 thing for you')
    expect(needsYouLine('Pine', 2)).toBe('Pine has 2 things for you')
  })
})

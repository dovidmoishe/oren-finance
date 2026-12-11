import { expect, it } from '@jest/globals'
import { historyReplay } from '../history-replay'
import { filmHtml } from '../../components/history-replay/film'

it('keeps both lines anchored to the starting cash and reports fills at the recorded close', () => {
  const play = {
    kind: 'sell',
    asset: 'QQQ',
    usd: 99,
    price: 99,
    shares: 1,
    costUsd: 0,
    reason: null,
    explanation: 'Private rule text',
  } as const
  const day = {
    session: '2026-12-10',
    at: '2026-12-10T21:00:00Z',
    closes: {},
    targets: {},
    checks: [],
    plays: [play],
    equityUsd: 99,
    cashUsd: 99,
    buyAndHoldUsd: 103,
  }
  const replay = historyReplay(
    {
      days: [day, { ...day, session: '2026-12-11', plays: [], buyAndHoldUsd: 105 }],
      sources: [],
      startingUsd: 100,
      assets: ['QQQ'],
      stop: null,
      skips: 0,
      fills: 1,
      window: { from: day.session, to: '2026-12-11', sessions: 2 },
    },
    false,
  )
  expect(replay.points.map((p) => [p.value, p.hold, p.action])).toEqual([
    [100, 100, ''],
    [99, 103, 'Sold QQQ'],
    [99, 105, ''],
  ])
  expect(replay.points[2].change).toBe('-1.00%')
  const html = filmHtml({ ...replay, assets: '</script><script>alert(1)</script>' }, '')
  expect(html).not.toContain(play.explanation)
  expect(html).not.toContain('</script><script>alert')
})

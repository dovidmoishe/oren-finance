import type { StrategyTestResult } from '@/types/strategies'
import { formatPct, formatUsd } from './format'
import { changePct, PLAY_LABEL } from './strategies'
import { dayLabel, rangeLabel } from './test-window'

type ReplayInput = Pick<
  StrategyTestResult,
  'days' | 'assets' | 'startingUsd' | 'fills' | 'skips' | 'stop' | 'window' | 'sources'
>

// Pass only the marks and public labels needed for the clip into the local renderer.
export function historyReplay(result: ReplayInput, demo: boolean) {
  const { startingUsd, days, stop } = result
  function marks(value: number, hold: number) {
    return {
      value,
      hold,
      amount: formatUsd(value),
      change: formatPct(changePct(value, startingUsd) ?? undefined),
      benchmark: formatUsd(hold),
    }
  }
  const start = { ...marks(startingUsd, startingUsd), date: 'Starting balance', action: '' }
  const points = days.map((day) => {
    const plays = day.plays.filter((play) => play.kind !== 'hold')
    const first = plays[0]
    const label = first ? [PLAY_LABEL[first.kind], first.asset].filter(Boolean).join(' ') : ''
    const action =
      stop?.session === day.session ? 'Limit reached' : label + (plays.length > 1 ? ' +' + (plays.length - 1) : '')
    return { ...marks(day.equityUsd, day.buyAndHoldUsd), date: dayLabel(day.session), action }
  })
  const providers = new Set(result.sources.map((s) => (s.source === 'coingecko' ? 'CoinGecko' : 'Tokens')))
  return {
    attribution: !demo && providers.size ? 'Data from ' + [...providers].join(' & ') : '',
    points: [start, ...points],
    assets: result.assets.slice(0, 4).join(' · ') + (result.assets.length > 4 ? ' +' + (result.assets.length - 4) : ''),
    range: rangeLabel(result.window.from, result.window.to),
    summary: [
      result.fills + (result.fills === 1 ? ' trade' : ' trades'),
      result.skips + ' skipped',
      stop && 'Limit reached',
    ]
      .filter(Boolean)
      .join(' · '),
    disclosure: demo ? 'Demo data · Simulated trades' : 'Paper simulation · Past prices',
    duration: Math.min(18000, Math.max(2500, Math.min(6000, days.length * 650), days.length * 140)),
  }
}

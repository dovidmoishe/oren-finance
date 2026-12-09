import { View } from 'react-native'
import { ThinkingLine } from './thinking-dots'
import type { AgentToolActivity } from '@/types'

const LABELS: Record<string, [running: string, done: string]> = {
  getStock: ['Looking up the stock', 'Looked up the stock'],
  getStockChart: ['Loading the chart', 'Loaded the chart'],
  analyzeStock: ['Running the analysis', 'Ran the analysis'],
  getPortfolio: ['Reading your portfolio', 'Read your portfolio'],
  getSwapQuote: ['Getting a quote', 'Got a quote'],
  prepareSwap: ['Preparing the trade', 'Prepared the trade'],
  searchStocks: ['Searching stocks', 'Searched stocks'],
  getStockNews: ['Reading the news', 'Read the news'],
  isMarketOpen: ['Checking market hours', 'Checked market hours'],
}

const label = (a: AgentToolActivity) => {
  const pair = LABELS[a.toolName]
  if (!pair) return a.toolName
  return a.status === 'running' ? pair[0] : pair[1]
}

/** A small caption under the typing bubble with the step Oren is on. Gone once the answer lands. */
export function ToolActivity({ activities, done }: { activities: AgentToolActivity[]; done?: boolean }) {
  if (!activities.length || done) return null
  const current = activities.find((a) => a.status === 'running') ?? activities[activities.length - 1]
  return (
    <View className="mt-1.5 px-1">
      <ThinkingLine key={current.callId} label={label(current)} />
    </View>
  )
}

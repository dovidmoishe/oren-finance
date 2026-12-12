import { View } from 'react-native'
import { PortfolioCard } from './portfolio-card'
import { StockCard } from './stock-card'
import { StrategyDraftCard } from './strategy-draft-card'
import { StrategyProposalCard } from './strategy-proposal-card'
import { QuoteCard } from './quote-card'
import { TradeCard } from './trade-card'
import type { AgentArtifact, QuoteResponse } from '@/types'

/**
 * Renders a turn's tool results as native cards. A quote followed by its
 * prepared swap collapses into one trade card. Types without a mobile card yet
 * are skipped; the assistant text still describes them.
 */
export function ArtifactList({ artifacts }: { artifacts: AgentArtifact[] }) {
  const quotes = artifacts.filter((a): a is Extract<AgentArtifact, { type: 'quote' }> => a.type === 'quote')
  const prepared = new Set(artifacts.flatMap((a) => (a.type === 'prepared_swap' ? [a.data.quoteId] : [])))
  const quoteFor = (quoteId: string): QuoteResponse | undefined => quotes.find((q) => q.data.id === quoteId)?.data

  const cards = artifacts.flatMap((artifact, index) => {
    const key = `${artifact.type}-${index}`
    switch (artifact.type) {
      case 'stock':
        return [<StockCard key={key} stock={artifact.data} />]
      case 'portfolio':
        return [<PortfolioCard key={key} portfolio={artifact.data} />]
      case 'prepared_swap':
        return [<TradeCard key={key} prepared={artifact.data} quote={quoteFor(artifact.data.quoteId)} />]
      case 'strategy_draft':
        return [<StrategyDraftCard key={key} artifact={artifact.data} />]
      case 'strategy_run_proposal':
        return [<StrategyProposalCard key={key} proposal={artifact.data} />]
      case 'quote':
        // A quote that already has its prepared swap shows inside that trade card; any other
        // quote is the agent's offer and gets its own card with Review.
        return prepared.has(artifact.data.id) ? [] : [<QuoteCard key={key} quote={artifact.data} />]
      default:
        return []
    }
  })

  if (!cards.length) return null
  return <View className="mt-2 gap-2">{cards}</View>
}

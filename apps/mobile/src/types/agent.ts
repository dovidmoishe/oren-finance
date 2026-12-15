import type { BasketResponse, ExecutionPreparedTransaction, PreparedBasketPurchase, QuoteResponse } from './execution'
import type { LimitOrderProposal, LimitOrderRecord } from './limit-order'
import type { PortfolioSummary } from './portfolio'
import type { StockAnalysis, StockDetail, StockSummary } from './stock'
import type { PreparedVaultTransaction, VaultPosition } from './vault'
import type { CopyPortfolioProposal } from './social'
import type { TradingCalendarDayResponse, TradingCalendarResponse } from './calendar'
import type { BitgetMarketContext } from './bitget'

export type AgentPage =
  'dashboard' | 'calendar' | 'leaderboard' | 'markets' | 'explore' | 'stock' | 'vault' | 'activity'
export type AgentArtifactDensity = 'inline' | 'chips' | 'rail'
export type AgentRole = 'user' | 'assistant'
export type AgentToolStatus = 'running' | 'completed' | 'failed'

export interface AgentPortfolioPositionContext {
  assetId: string
  ticker: string
  name: string
  quantity: number
  valueUsd: number
  allocationPct: number
  change24hPct?: number
}

export interface AgentPortfolioContext {
  totalValueUsd: number
  availableValueUsd: number
  lockedValueUsd: number
  cashValueUsd?: number
  changeUsd?: number
  changePct?: number
  positions: AgentPortfolioPositionContext[]
  updatedAt?: string
}

export interface AgentPageContext {
  page: AgentPage
  assetId?: string
}

export interface AgentToolActivity {
  callId: string
  toolName: string
  /** Plain words for this step from the API, e.g. "Listing your strategies". */
  label?: string
  status: AgentToolStatus
  error?: string
}

export interface AgentVaultSummary {
  walletAddress: string
  totalLockedValueUsd: number
  positions: VaultPosition[]
}

export type AgentArtifact =
  | { type: 'research'; data: import('./research').StockResearch }
  | { type: 'portfolio'; data: PortfolioSummary }
  | { type: 'stock'; data: StockDetail }
  | { type: 'bitget_market'; data: BitgetMarketContext }
  | { type: 'analysis'; data: StockAnalysis }
  | { type: 'opportunities'; data: StockSummary[] }
  | { type: 'quote'; data: QuoteResponse }
  | { type: 'limit_order'; data: LimitOrderProposal }
  | { type: 'limit_orders'; data: LimitOrderRecord[] }
  | { type: 'prepared_swap'; data: ExecutionPreparedTransaction }
  | { type: 'basket'; data: BasketResponse }
  | { type: 'prepared_basket'; data: PreparedBasketPurchase }
  | { type: 'prepared_lock'; data: PreparedVaultTransaction }
  | { type: 'prepared_unlock'; data: PreparedVaultTransaction }
  | { type: 'copy_portfolio_proposal'; data: CopyPortfolioProposal }
  | { type: 'trading_calendar'; data: TradingCalendarResponse }
  | { type: 'trading_calendar_day'; data: TradingCalendarDayResponse }
  | { type: 'vaults'; data: AgentVaultSummary }
  | { type: 'strategy_draft'; data: import('./strategies').StrategyDraftArtifact }
  | { type: 'strategy_run_proposal'; data: import('./strategies').StrategyRunProposal }

export interface AgentDisplayMessage {
  id: string
  role: AgentRole
  content: string
  createdAt: string
  activities?: AgentToolActivity[]
  artifacts?: AgentArtifact[]
  interrupted?: boolean
  streaming?: boolean
  /** The tagged agent on a user message, or the agent that answered a reply; absent on older messages. */
  agent?: AgentTag
}

/** One of the user's agents (a paper run), as chat shows it. `id` is the run id. */
export interface AgentTag {
  id: string
  name: string
}

export interface AgentRecentThread {
  id: string
  title: string
  updatedAt: string
}

export interface AgentRequest {
  walletAddress: string
  threadId?: string
  message: string
  context?: AgentPageContext
  /** Run id of the agent the user tagged: it answers from its own records. */
  agentId?: string
  /** A catalog id from GET /agent/models; left out, the server uses the saved choice. */
  model?: string
}

// One definition with the web app; see apps/web/components/agent/agent-models-wire.ts.
export type {
  AgentModelOption,
  AgentModelProvider,
  AgentModelsResponse,
} from '../../../web/components/agent/agent-models-wire'

export interface AgentResponse {
  threadId: string
  message: AgentDisplayMessage
  artifacts?: AgentArtifact[]
  events?: AgentStreamEvent[]
}

export interface AgentThreadMessagesResponse {
  thread: {
    id: string
    walletAddress: string
    createdAt: string
    updatedAt: string
  }
  messages: AgentDisplayMessage[]
}

interface AgentStreamEventBase {
  turnId: string
  sequence: number
  timestamp: string
}

export type AgentStreamEvent =
  | (AgentStreamEventBase & {
      type: 'turn_started'
      threadId: string
      message: AgentDisplayMessage
    })
  | (AgentStreamEventBase & { type: 'assistant_delta'; delta: string })
  | (AgentStreamEventBase & { type: 'assistant_reset' })
  | (AgentStreamEventBase & {
      type: 'tool_started'
      callId: string
      toolName: string
      label?: string
    })
  | (AgentStreamEventBase & {
      type: 'tool_completed'
      callId: string
      toolName: string
      label?: string
      artifact?: AgentArtifact
    })
  | (AgentStreamEventBase & {
      type: 'tool_failed'
      callId: string
      toolName: string
      label?: string
      error: string
    })
  | (AgentStreamEventBase & {
      type: 'turn_completed'
      threadId: string
      message: AgentDisplayMessage
      artifacts?: AgentArtifact[]
    })
  | (AgentStreamEventBase & {
      type: 'turn_failed'
      error: { code: string; message: string; retryable: boolean }
    })

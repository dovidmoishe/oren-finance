import { parseAgentTag } from '@/lib/agents'
import { mapStockDetail, mapStockSummary } from './market-service'
import { mapPortfolio } from './portfolio-service'
import type { AgentArtifact, AgentDisplayMessage, AgentStreamEvent, VaultPosition } from '@/types'

type UnknownRecord = Record<string, unknown>

/**
 * The agent sends API shapes (`Equity.id`, `price`, `logo`); cards read the app's
 * shapes (`assetId`, `priceUsd`, `logoUrl`). Every event and message passes through here
 * before it reaches the store. Mirrors `apps/web/services/agent-service.ts`.
 */
export function normalizeEvent(event: AgentStreamEvent): AgentStreamEvent {
  if (event.type === 'tool_completed' && event.artifact) {
    return { ...event, artifact: normalizeArtifact(event.artifact) }
  }
  if (event.type === 'turn_started') return { ...event, message: normalizeMessage(event.message) }
  if (event.type === 'turn_completed') {
    return { ...event, message: normalizeMessage(event.message), artifacts: event.artifacts?.map(normalizeArtifact) }
  }
  return event
}

export function normalizeMessage(message: AgentDisplayMessage): AgentDisplayMessage {
  return {
    ...message,
    createdAt: String(message.createdAt),
    artifacts: message.artifacts?.map(normalizeArtifact),
    // Older messages carry no agent, and one that does not parse is dropped rather than shown.
    agent: parseAgentTag(message.agent),
  }
}

export function normalizeArtifact(artifact: AgentArtifact): AgentArtifact {
  // The wire payload is the API's shape, not the app's, until it is mapped below.
  const raw = artifact as unknown as { type: AgentArtifact['type']; data: unknown }
  const data = isRecord(raw.data) ? raw.data : {}
  switch (raw.type) {
    case 'portfolio':
      return { type: 'portfolio', data: mapPortfolio(data as never) }
    case 'stock':
      return { type: 'stock', data: mapStockDetail(data as never) }
    case 'opportunities':
      return {
        type: 'opportunities',
        data: Array.isArray(raw.data) ? raw.data.map((item) => mapStockSummary(item as never)) : [],
      }
    case 'vaults':
      return {
        type: 'vaults',
        data: {
          walletAddress: String(data.walletAddress ?? ''),
          totalLockedValueUsd: Number(data.totalLockedValueUsd ?? 0),
          positions: Array.isArray(data.positions) ? data.positions.map(normalizeVaultPosition) : [],
        },
      }
    default:
      return artifact
  }
}

function normalizeVaultPosition(value: unknown): VaultPosition {
  const position = isRecord(value) ? value : {}
  return {
    lockAddress: String(position.lockAddress ?? ''),
    owner: String(position.owner ?? ''),
    assetId: typeof position.assetId === 'string' ? position.assetId : undefined,
    ticker: typeof position.ticker === 'string' ? position.ticker : undefined,
    name: typeof position.name === 'string' ? position.name : undefined,
    mint: String(position.mint ?? ''),
    quantity: Number(position.quantity ?? position.amount ?? 0),
    valueUsd: typeof position.valueUsd === 'number' ? position.valueUsd : undefined,
    createdAt: String(position.createdAt ?? ''),
    unlockAt: String(position.unlockAt ?? ''),
    transactionSignature: typeof position.transactionSignature === 'string' ? position.transactionSignature : undefined,
  }
}

function isRecord(value: unknown): value is UnknownRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

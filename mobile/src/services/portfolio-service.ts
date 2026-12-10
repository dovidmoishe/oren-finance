import { apiRequest } from './api-client'
import { DEMO_MODE } from './config'
import { demoPortfolio } from './demo-fixtures'
import type { PortfolioSummary } from '@/types'

interface ApiPortfolioPosition {
  assetId: string
  ticker: string
  name: string
  logo?: string
  quantity: number
  availableAmount: number
  lockedAmount: number
  currentPrice: number
  valueUsd: number
  availableValueUsd: number
  lockedValueUsd: number
  allocationPercent: number
  priceChange24h?: number
}

interface ApiPortfolioSummary {
  walletAddress: string
  totalValueUsd: number
  availableValueUsd: number
  lockedValueUsd: number
  cashValueUsd?: number
  absoluteChangeUsd?: number
  percentChange?: number
  updatedAt: string
  positions?: ApiPortfolioPosition[]
}

export function getPortfolio(wallet: string): Promise<PortfolioSummary> {
  if (DEMO_MODE) return Promise.resolve(demoPortfolio(wallet))
  return apiRequest<ApiPortfolioSummary>(`/portfolio/${encodeURIComponent(wallet)}`).then(mapPortfolio)
}

export function mapPortfolio(portfolio: ApiPortfolioSummary): PortfolioSummary {
  return {
    wallet: portfolio.walletAddress,
    totalValueUsd: portfolio.totalValueUsd,
    availableValueUsd: portfolio.availableValueUsd,
    lockedValueUsd: portfolio.lockedValueUsd,
    cashValueUsd: portfolio.cashValueUsd ?? 0,
    changeUsd: portfolio.absoluteChangeUsd,
    changePct: portfolio.percentChange,
    updatedAt: portfolio.updatedAt,
    positions: (portfolio.positions ?? []).map((p) => ({
      assetId: p.assetId,
      ticker: p.ticker,
      name: p.name,
      logoUrl: p.logo,
      quantity: p.quantity,
      availableQuantity: p.availableAmount,
      lockedQuantity: p.lockedAmount,
      priceUsd: p.currentPrice,
      valueUsd: p.valueUsd,
      availableValueUsd: p.availableValueUsd,
      lockedValueUsd: p.lockedValueUsd,
      allocationPct: p.allocationPercent,
      change24hPct: p.priceChange24h,
    })),
  }
}

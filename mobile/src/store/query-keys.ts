import type { ChartRange } from '@/types'

/** Every query key in one place, so invalidation never guesses at a shape. */
export const queryKeys = {
  stock: (assetId: string) => ['stock', assetId] as const,
  chart: (assetId: string, range: ChartRange) => ['stock', assetId, 'chart', range] as const,
  coingecko: (assetId: string) => ['stock', assetId, 'coingecko'] as const,
  search: (query: string) => ['stocks', 'search', query] as const,
  portfolio: (wallet: string) => ['portfolio', wallet] as const,
  portfolios: ['portfolio'] as const,
  alerts: (assetId?: string) => (assetId ? (['alerts', assetId] as const) : (['alerts'] as const)),
  allAlerts: ['alerts'] as const,
}

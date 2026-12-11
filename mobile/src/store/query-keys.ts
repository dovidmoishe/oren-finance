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
  tickerLogo: (ticker: string) => ['stocks', 'logo', ticker] as const,
  agentModels: (wallet: string) => ['agent', 'models', wallet] as const,
  strategyAccess: ['strategies', 'access'] as const,
  strategies: ['strategies', 'list'] as const,
  strategyVersion: (id: string) => ['strategies', 'version', id] as const,
  strategyRuns: ['strategies', 'runs'] as const,
  strategyRun: (id: string) => ['strategies', 'run', id] as const,
  runFindings: (runId: string) => ['strategies', 'run', runId, 'findings'] as const,
  strategyTests: (versionId?: string) => ['strategies', 'tests', versionId ?? 'all'] as const,
  strategyTest: (id: string) => ['strategies', 'test', id] as const,
  strategyDraft: (id: string) => ['strategies', 'draft', id] as const,
}

import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { getStock, getStockChart, searchStocks } from '@/services/market-service'
import { queryKeys } from './query-keys'
import type { ChartRange } from '@/types'

export function useStock(assetId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.stock(assetId ?? ''),
    queryFn: ({ signal }) => getStock(assetId as string, signal),
    enabled: Boolean(assetId),
    refetchInterval: 60_000,
  })
}

export function useStockChart(assetId: string | undefined, range: ChartRange) {
  return useQuery({
    queryKey: queryKeys.chart(assetId ?? '', range),
    queryFn: ({ signal }) => getStockChart(assetId as string, range, signal),
    enabled: Boolean(assetId),
    // Intraday lines move; longer ranges barely change within a session.
    staleTime: range === '1D' ? 60_000 : 10 * 60_000,
    // Keep the old line on screen while another range loads.
    placeholderData: keepPreviousData,
  })
}

export function useStockSearch(query: string) {
  const q = query.trim()
  return useQuery({
    queryKey: queryKeys.search(q.toLowerCase()),
    queryFn: ({ signal }) => searchStocks(q, signal),
    enabled: q.length > 0,
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  })
}

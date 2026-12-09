import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { getStock, getStockChart, getStockCoinGecko, searchStocks } from '@/services/market-service'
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

/** CoinGecko's price for the stock's token. Not every stock is listed; a 404 means none (4xx is never retried). */
export function useStockCoinGecko(assetId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.coingecko(assetId ?? ''),
    queryFn: ({ signal }) => getStockCoinGecko(assetId as string, signal),
    enabled: Boolean(assetId),
    staleTime: 60_000,
    refetchInterval: 60_000,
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

import { useQuery } from '@tanstack/react-query'
import { getPortfolio } from '@/services/portfolio-service'
import { refreshWidget } from '@/widget/task-handler'
import { queryKeys } from './query-keys'

export function usePortfolio(wallet: string | undefined) {
  return useQuery({
    queryKey: queryKeys.portfolio(wallet ?? ''),
    queryFn: async () => {
      const portfolio = await getPortfolio(wallet as string)
      // The home screen widget follows your largest holdings, topped up with a starter list.
      void refreshWidget([...portfolio.positions].sort((a, b) => b.valueUsd - a.valueUsd).map((p) => p.assetId))
      return portfolio
    },
    enabled: Boolean(wallet),
    refetchInterval: 60_000,
  })
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createAlert, deleteAlert, listAlerts } from '@/services/alerts-service'
import { queryKeys } from './query-keys'
import type { CreatePriceAlertRequest } from '@/types'

/** Your alerts, for one stock when `assetId` is given (which also returns the variants that can carry one). */
export function usePriceAlerts(assetId?: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.alerts(assetId),
    queryFn: ({ signal }) => listAlerts(assetId, signal),
    enabled,
  })
}

export function useCreatePriceAlert() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (request: CreatePriceAlertRequest) => createAlert(request),
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.allAlerts }),
  })
}

export function useDeletePriceAlert() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deleteAlert(id),
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.allAlerts }),
  })
}

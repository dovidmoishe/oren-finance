import * as Haptics from 'expo-haptics'
import { create } from 'zustand'
import { signPreparedSwap } from '@/services/execution-service'
import { isWalletCancellation } from '@/services/wallet-service'
import { queryClient } from './query-client'
import { queryKeys } from './query-keys'
import type { ExecutionPreparedTransaction, QuoteResponse, TradeSigningState } from '@/types'

interface TradeState {
  /** Prepared trades awaiting review, keyed by executionId. */
  pending: Record<string, { prepared: ExecutionPreparedTransaction; quote?: QuoteResponse }>
  signing: Record<string, TradeSigningState>
  stage: (prepared: ExecutionPreparedTransaction, quote?: QuoteResponse) => void
  sign: (executionId: string) => Promise<void>
}

export const useTradeStore = create<TradeState>((set, get) => ({
  pending: {},
  signing: {},

  stage(prepared, quote) {
    set((s) => ({ pending: { ...s.pending, [prepared.executionId]: { prepared, quote } } }))
  },

  async sign(executionId) {
    const entry = get().pending[executionId]
    const current = get().signing[executionId]?.status
    if (!entry || current === 'signing' || current === 'submitted' || current === 'confirmed') return
    const update = (next: Omit<TradeSigningState, 'executionId'>) =>
      set((s) => ({ signing: { ...s.signing, [executionId]: { executionId, ...next } } }))

    update({ status: 'signing' })
    try {
      const signature = await signPreparedSwap(entry.prepared, entry.quote)
      update({ status: 'submitted', signature })
      refreshHoldings()
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    } catch (error) {
      update({
        status: 'failed',
        error: isWalletCancellation(error)
          ? 'You cancelled in the wallet. Nothing was sent.'
          : error instanceof Error
            ? error.message
            : 'The trade could not be sent.',
      })
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
    }
  },
}))

/** Balances change once the swap lands: refetch now, and again after it has had time to confirm. */
function refreshHoldings() {
  const refresh = () => void queryClient.invalidateQueries({ queryKey: queryKeys.portfolios })
  refresh()
  setTimeout(refresh, 8_000)
}

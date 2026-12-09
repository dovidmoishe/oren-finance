import * as Haptics from 'expo-haptics'
import { create } from 'zustand'
import { confirmQueued, queueConfirm, queuedConfirms, signAndBroadcast } from '@/services/execution-service'
import { isWalletCancellation } from '@/services/wallet-service'
import { queryClient } from './query-client'
import { queryKeys } from './query-keys'
import { useWalletStore } from './wallet-store'
import type { ExecutionPreparedTransaction, QuoteResponse, TradeSigningState } from '@/types'

interface TradeState {
  /** Prepared trades awaiting review, keyed by executionId. */
  pending: Record<string, { prepared: ExecutionPreparedTransaction; quote?: QuoteResponse }>
  signing: Record<string, TradeSigningState>
  stage: (prepared: ExecutionPreparedTransaction, quote?: QuoteResponse) => void
  sign: (executionId: string) => Promise<void>
  /** Hands a broadcast trade's signature to the API again; never reopens the wallet. */
  retryConfirm: (executionId: string) => Promise<void>
  /** Retries every broadcast trade the API has not recorded, e.g. after a restart. */
  flushConfirms: () => Promise<void>
}

export const useTradeStore = create<TradeState>((set, get) => {
  const update = (executionId: string, next: Partial<Omit<TradeSigningState, 'executionId'>>) =>
    set((s) => ({
      signing: {
        ...s.signing,
        // A queued confirm restored after a restart has no state yet: it was submitted.
        [executionId]: {
          ...s.signing[executionId],
          ...next,
          status: next.status ?? s.signing[executionId]?.status ?? 'submitted',
          executionId,
        },
      },
    }))

  const confirm = async (executionId: string) => {
    const outcome = await confirmQueued(executionId)
    if (outcome.ok) update(executionId, { confirmError: undefined })
    else if (outcome.retryable) update(executionId, { confirmError: outcome.message })
    // The API refused the signature outright: the trade is on chain, but Oren will not track it.
    else update(executionId, { confirmError: undefined, error: outcome.message })
  }

  return {
    pending: {},
    signing: {},

    stage(prepared, quote) {
      set((s) => ({ pending: { ...s.pending, [prepared.executionId]: { prepared, quote } } }))
    },

    async sign(executionId) {
      const entry = get().pending[executionId]
      const current = get().signing[executionId]?.status
      if (!entry || current === 'signing' || current === 'submitted' || current === 'confirmed') return

      update(executionId, { status: 'signing', error: undefined })
      let signature: string
      try {
        signature = await signAndBroadcast(entry.prepared, useWalletStore.getState().kind, entry.quote)
      } catch (error) {
        update(executionId, {
          status: 'failed',
          error: isWalletCancellation(error)
            ? 'You cancelled in the wallet. Nothing was sent.'
            : error instanceof Error
              ? error.message
              : 'The trade could not be sent.',
        })
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
        return
      }

      // Broadcast: record it before anything else can fail, so the trade is never shown as unsent.
      queueConfirm({
        executionId,
        quoteId: entry.prepared.quoteId,
        wallet: entry.prepared.wallet,
        signature,
      })
      update(executionId, { status: 'submitted', signature })
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      refreshHoldings()
      await confirm(executionId)
    },

    retryConfirm: confirm,

    async flushConfirms() {
      for (const request of queuedConfirms()) {
        update(request.executionId, { signature: request.signature })
        await confirm(request.executionId)
      }
    },
  }
})

/** Balances change once the swap lands: refetch now, and again after it has had time to confirm. */
function refreshHoldings() {
  const refresh = () => void queryClient.invalidateQueries({ queryKey: queryKeys.portfolios })
  refresh()
  setTimeout(refresh, 8_000)
}

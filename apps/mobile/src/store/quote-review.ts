import { useMutation } from '@tanstack/react-query'
import { intentFromQuote, secondsLeft } from '@/lib/quote'
import { getQuote, prepareExecution } from '@/services/execution-service'
import { useTradeStore } from '@/store/trade-store'
import { useWalletStore } from '@/store/wallet-store'
import type { ExecutionPreparedTransaction, QuoteResponse } from '@/types'

/** A quote this close to expiring is refreshed first, so the wallet never signs a stale route. */
const MIN_SECONDS = 5

/**
 * Review a quote from chat: refresh it if it has expired, have the API prepare the
 * transaction for the signed-in wallet, and stage it for the review sheet. Nothing is
 * signed here; the review sheet asks for that.
 */
export function useReviewQuote() {
  const stage = useTradeStore((s) => s.stage)
  return useMutation({
    mutationFn: async (
      quote: QuoteResponse,
    ): Promise<{ prepared: ExecutionPreparedTransaction; quote: QuoteResponse }> => {
      const wallet = useWalletStore.getState().address
      if (!wallet) throw new Error('Sign in to trade.')
      const live = secondsLeft(quote) > MIN_SECONDS ? quote : await getQuote({ ...intentFromQuote(quote), wallet })
      const prepared = await prepareExecution({ quoteId: live.id, wallet })
      stage(prepared, live)
      return { prepared, quote: live }
    },
  })
}

import { apiRequest } from './api-client'
import { DEMO_MODE } from './config'
import { signAndSendPreparedTransaction, signWalletMessage } from './wallet-service'
import type { ConfirmExecutionRequest, ExecutionPreparedTransaction, ExecutionStatus, QuoteResponse } from '@/types'

/**
 * The user's own wallet signs every trade over MWA: prepare (API) → sign and
 * broadcast (wallet) → confirm (API records the signature for tracking).
 */
export async function signPreparedSwap(prepared: ExecutionPreparedTransaction, quote?: QuoteResponse) {
  if (Date.parse(prepared.expiresAt) <= Date.now()) {
    throw new Error('This trade expired. Ask Oren for a fresh quote.')
  }
  if (DEMO_MODE) {
    // Demo fixtures carry no real transaction, so prove the wallet round trip with a message signature.
    await signWalletMessage(
      `Oren demo: approve ${quote ? `${quote.side} ${quote.ticker}` : 'trade'} ${prepared.executionId}`,
    )
    return `demo${prepared.executionId}`
  }
  const signature = await signAndSendPreparedTransaction(prepared.transaction)
  await confirmExecution({
    executionId: prepared.executionId,
    quoteId: prepared.quoteId,
    wallet: prepared.wallet,
    signature,
  })
  return signature
}

export function confirmExecution(request: ConfirmExecutionRequest) {
  return apiRequest<ExecutionStatus>('/execution/confirm', { method: 'POST', body: request, authenticated: true })
}

import {
  createSolanaRpc,
  getBase64EncodedWireTransaction,
  getBase64Encoder,
  getSignatureFromTransaction,
  getTransactionDecoder,
} from '@solana/kit'
import { ApiError, apiRequest } from './api-client'
import { DEMO_MODE, SOLANA_RPC_URL } from './config'
import { currentAccount, privy } from './privy-service'
import { readJson, writeJson } from './storage'
import { signAndSendPreparedTransaction, signWalletMessage } from './wallet-service'
import type {
  ConfirmExecutionRequest,
  ExecutionPreparedTransaction,
  ExecutionStatus,
  PrepareExecutionRequest,
  QuoteResponse,
  TradeIntent,
  WalletKind,
} from '@/types'

const rpc = createSolanaRpc(SOLANA_RPC_URL)

/** A fresh quote for the same trade, for when the one in chat has expired. */
export function getQuote(intent: TradeIntent) {
  return apiRequest<QuoteResponse>('/execution/quote', { method: 'POST', body: intent })
}

/** The unsigned transaction for a reviewed quote, built by the API for the signed-in wallet. */
export function prepareExecution(request: PrepareExecutionRequest) {
  return apiRequest<ExecutionPreparedTransaction>('/execution/prepare', {
    method: 'POST',
    body: request,
    authenticated: true,
  })
}

/**
 * Signs the API-prepared trade with the wallet that owns it and broadcasts it;
 * returns the base58 signature. The API is not called here: the caller records
 * the signature first, then confirms (see `confirmQueued`).
 *
 * - `embedded`: the Privy wallet signs, and Oren's RPC broadcasts, like the web app.
 * - `mwa`: the user's own wallet signs and sends over Mobile Wallet Adapter.
 */
export async function signAndBroadcast(
  prepared: ExecutionPreparedTransaction,
  kind: WalletKind | undefined,
  quote?: QuoteResponse,
): Promise<string> {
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
  if (kind === 'embedded') return signAndSendEmbedded(prepared)
  return signAndSendPreparedTransaction(prepared.transaction)
}

async function signAndSendEmbedded(prepared: ExecutionPreparedTransaction) {
  // The trade was prepared for one wallet; never sign it with another.
  if (currentAccount()?.walletAddress !== prepared.wallet) {
    throw new Error('Your wallet changed. Ask Oren for a fresh quote.')
  }
  // Copied because kit's encoder returns a read-only view and Privy takes a plain Uint8Array.
  const unsigned = new Uint8Array(getBase64Encoder().encode(prepared.transaction))
  const signed = await privy().signEmbeddedTransaction(unsigned)
  const transaction = getTransactionDecoder().decode(signed)
  // Known before sending, so a lost RPC response never loses the signature.
  // Resending the same signed bytes is harmless: the network keeps one copy.
  const signature = getSignatureFromTransaction(transaction)
  await rpc
    .sendTransaction(getBase64EncodedWireTransaction(transaction), {
      encoding: 'base64',
      preflightCommitment: 'confirmed',
    })
    .send()
  return signature
}

export function confirmExecution(request: ConfirmExecutionRequest) {
  return apiRequest<ExecutionStatus>('/execution/confirm', { method: 'POST', body: request, authenticated: true })
}

// Broadcast trades the API has not recorded yet. Kept on the device so an app
// restart or a dropped connection can still hand the signature to the API.
const OUTBOX_KEY = 'oren-trade-confirms-v1'

export function queuedConfirms(): ConfirmExecutionRequest[] {
  return readJson<ConfirmExecutionRequest[]>(OUTBOX_KEY) ?? []
}

export function queueConfirm(request: ConfirmExecutionRequest) {
  writeJson(OUTBOX_KEY, [...queuedConfirms().filter((r) => r.executionId !== request.executionId), request])
}

function dequeue(executionId: string) {
  writeJson(
    OUTBOX_KEY,
    queuedConfirms().filter((r) => r.executionId !== executionId),
  )
}

export type ConfirmOutcome = { ok: true } | { ok: false; retryable: boolean; message: string }

/**
 * Hands one queued signature to the API. The API forgets a quote once it has
 * recorded it, so a 404 on a retry means an earlier attempt already landed.
 * Other 4xx answers will not change on retry; network and 5xx errors stay queued.
 */
export async function confirmQueued(executionId: string): Promise<ConfirmOutcome> {
  const request = queuedConfirms().find((r) => r.executionId === executionId)
  if (!request) return { ok: true }
  if (DEMO_MODE) {
    dequeue(executionId)
    return { ok: true }
  }
  try {
    await confirmExecution(request)
    dequeue(executionId)
    return { ok: true }
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      dequeue(executionId)
      return { ok: true }
    }
    if (error instanceof ApiError && error.status < 500 && error.status !== 401 && error.status !== 429) {
      dequeue(executionId)
      return { ok: false, retryable: false, message: error.message }
    }
    return { ok: false, retryable: true, message: 'Sent, but Oren could not record it yet.' }
  }
}

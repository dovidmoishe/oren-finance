import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals'
import { ApiError } from '../api-client'

const mockMemory = new Map<string, string>()
jest.mock('../storage', () => ({
  readJson: (key: string) => (mockMemory.has(key) ? JSON.parse(mockMemory.get(key) as string) : undefined),
  writeJson: (key: string, value: unknown) => mockMemory.set(key, JSON.stringify(value)),
}))
jest.mock('../config', () => ({ DEMO_MODE: false, SOLANA_RPC_URL: 'https://rpc.test' }))

const mockApiRequest = jest.fn<(...args: unknown[]) => Promise<unknown>>()
jest.mock('../api-client', () => ({
  ...jest.requireActual<object>('../api-client'),
  apiRequest: (...a: unknown[]) => mockApiRequest(...a),
}))

const mockSignEmbedded = jest.fn<(...args: unknown[]) => Promise<unknown>>()
let mockAccount: { walletAddress?: string } | undefined
jest.mock('../privy-service', () => ({
  currentAccount: () => mockAccount,
  privy: () => ({ signEmbeddedTransaction: mockSignEmbedded }),
}))

const mockSignAndSendMwa = jest.fn<(...args: unknown[]) => Promise<unknown>>()
jest.mock('../wallet-service', () => ({
  signAndSendPreparedTransaction: (...a: unknown[]) => mockSignAndSendMwa(...a),
  signWalletMessage: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
}))

const mockSendTransaction = jest.fn<(...args: unknown[]) => Promise<unknown>>()
jest.mock('@solana/kit', () => ({
  ...jest.requireActual<object>('@solana/kit'),
  createSolanaRpc: () => ({ sendTransaction: (...a: unknown[]) => ({ send: () => mockSendTransaction(...a) }) }),
  getTransactionDecoder: () => ({ decode: () => ({ messageBytes: new Uint8Array(), signatures: {} }) }),
  getSignatureFromTransaction: () => 'SIG-embedded',
  getBase64EncodedWireTransaction: () => 'signed-base64',
}))

// Imported after the mocks above are registered.
import { confirmQueued, queueConfirm, queuedConfirms, signAndBroadcast } from '../execution-service'

const prepared = {
  executionId: 'exec-1',
  quoteId: 'quote-1',
  wallet: 'EmbeddedWallet111',
  transaction: 'AAAA',
  expiresAt: new Date(Date.now() + 60_000).toISOString(),
} as never

const request = { executionId: 'exec-1', quoteId: 'quote-1', wallet: 'EmbeddedWallet111', signature: 'SIG' }

beforeEach(() => {
  mockMemory.clear()
  jest.clearAllMocks()
  mockAccount = { walletAddress: 'EmbeddedWallet111' }
})

describe('signAndBroadcast', () => {
  it('signs embedded-wallet trades with Privy and broadcasts them itself', async () => {
    mockSignEmbedded.mockResolvedValue(new Uint8Array([1, 2, 3]))
    mockSendTransaction.mockResolvedValue('SIG-embedded')
    await expect(signAndBroadcast(prepared, 'embedded')).resolves.toBe('SIG-embedded')
    expect(mockSignEmbedded).toHaveBeenCalledTimes(1)
    expect(mockSendTransaction).toHaveBeenCalledWith('signed-base64', expect.objectContaining({ encoding: 'base64' }))
    expect(mockSignAndSendMwa).not.toHaveBeenCalled()
  })

  it('keeps Mobile Wallet Adapter for the user’s own wallet', async () => {
    mockSignAndSendMwa.mockResolvedValue('SIG-mwa')
    await expect(signAndBroadcast(prepared, 'mwa')).resolves.toBe('SIG-mwa')
    expect(mockSignEmbedded).not.toHaveBeenCalled()
  })

  it('refuses to sign a trade prepared for another wallet', async () => {
    mockAccount = { walletAddress: 'SomeoneElse' }
    await expect(signAndBroadcast(prepared, 'embedded')).rejects.toThrow('Your wallet changed')
    expect(mockSignEmbedded).not.toHaveBeenCalled()
  })
})

describe('confirmQueued', () => {
  it('removes the trade once the API records it', async () => {
    queueConfirm(request)
    mockApiRequest.mockResolvedValue({})
    await expect(confirmQueued('exec-1')).resolves.toEqual({ ok: true })
    expect(queuedConfirms()).toEqual([])
  })

  it('keeps the signature queued when the API cannot be reached, so a retry needs no wallet', async () => {
    queueConfirm(request)
    mockApiRequest.mockRejectedValue(new TypeError('Network request failed'))
    await expect(confirmQueued('exec-1')).resolves.toMatchObject({ ok: false, retryable: true })
    expect(queuedConfirms()).toEqual([request])

    mockApiRequest.mockResolvedValue({})
    await expect(confirmQueued('exec-1')).resolves.toEqual({ ok: true })
    expect(queuedConfirms()).toEqual([])
  })

  it('keeps it queued on a server error and drops it on a 404 after an earlier success', async () => {
    queueConfirm(request)
    mockApiRequest.mockRejectedValueOnce(new ApiError('down', 503))
    await expect(confirmQueued('exec-1')).resolves.toMatchObject({ retryable: true })
    mockApiRequest.mockRejectedValueOnce(new ApiError('No pending execution', 404))
    await expect(confirmQueued('exec-1')).resolves.toEqual({ ok: true })
    expect(queuedConfirms()).toEqual([])
  })

  it('drops a signature the API refuses', async () => {
    queueConfirm(request)
    mockApiRequest.mockRejectedValue(new ApiError('signature does not match', 400))
    await expect(confirmQueued('exec-1')).resolves.toEqual({
      ok: false,
      retryable: false,
      message: 'signature does not match',
    })
    expect(queuedConfirms()).toEqual([])
  })
})

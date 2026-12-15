import { describe, expect, it, jest } from '@jest/globals'
import { address, type Transaction } from '@solana/kit'
import { createSeekerConnectAdapter, setUpSeekerConnect, type SeekerClient } from '../seeker-connect'

const WALLET = '6M8P5j6hysHdkvyxAqoevgTqN9HR21P4pGJNatMj4Q9V'
const signature = Uint8Array.from({ length: 64 }, (_, index) => index + 1)

function fakeClient(overrides: Partial<SeekerClient> = {}): SeekerClient {
  const authorization = {
    accounts: [{ address: WALLET, publicKey: new Uint8Array(32) }],
    authToken: 'token',
    chain: 'solana:mainnet',
    capabilities: { supportedTransactionVersions: [0], features: [], supportsSignAndSendTransactions: true },
  }
  return {
    configure: async () => undefined,
    walletAvailability: async () => 'certified',
    restore: async () => authorization,
    connect: async () => authorization,
    signMessages: async () => [signature],
    signAndSendTransactions: async () => [signature],
    disconnect: async () => undefined,
    ...overrides,
  }
}

const deps = { getMinContextSlot: async () => 7n, waitForForeground: async () => undefined }

describe('setUpSeekerConnect', () => {
  it('uses Seeker Connect only for a certified wallet, restoring its account', async () => {
    await expect(setUpSeekerConnect(fakeClient())).resolves.toEqual({ certified: true, restoredAddress: WALLET })
    await expect(setUpSeekerConnect(fakeClient({ walletAvailability: async () => 'other' }))).resolves.toEqual({
      certified: false,
    })
  })

  it('falls back to Mobile Wallet Adapter when the native module is missing', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    const client = fakeClient({
      configure: async () => {
        throw new Error('The SeekerConnect native module is not linked')
      },
    })
    await expect(setUpSeekerConnect(client)).resolves.toEqual({ certified: false })
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })
})

describe('createSeekerConnectAdapter', () => {
  it('builds the sign-in message only after the wallet hands back control, and detaches the signature', async () => {
    const order: string[] = []
    const message = 'oren.finance wants you to sign in'
    const bytes = new TextEncoder().encode(message)
    const signMessages = jest.fn<SeekerClient['signMessages']>(async () => [new Uint8Array([...bytes, ...signature])])
    const adapter = createSeekerConnectAdapter(fakeClient({ signMessages }), {
      ...deps,
      waitForForeground: async () => {
        order.push('foreground')
      },
    })

    const signed = await adapter.signInWithMessage(async (wallet) => {
      order.push(`build:${wallet}`)
      return message
    })

    expect(order).toEqual(['foreground', `build:${WALLET}`])
    expect(signMessages).toHaveBeenCalledWith([WALLET], [bytes])
    expect(signed).toEqual({ address: WALLET, message, signature })
    expect(adapter.currentAddress()).toBe(WALLET)
  })

  it('needs an account before signing a message, and forgets it on disconnect', async () => {
    const adapter = createSeekerConnectAdapter(fakeClient(), deps, address(WALLET))
    await expect(adapter.signMessage(new Uint8Array([1]))).resolves.toEqual(signature)
    await adapter.disconnect()
    expect(adapter.currentAddress()).toBeUndefined()
    await expect(adapter.signMessage(new Uint8Array([1]))).rejects.toThrow('Connect your wallet first')
  })

  it('sends the serialized transaction with the minimum context slot', async () => {
    const signAndSendTransactions = jest.fn<SeekerClient['signAndSendTransactions']>(async () => [signature])
    const adapter = createSeekerConnectAdapter(fakeClient({ signAndSendTransactions }), deps)
    const transaction = {
      messageBytes: new Uint8Array([9, 9, 9]),
      signatures: { [address(WALLET)]: null },
    } as unknown as Transaction

    await expect(adapter.signAndSendTransaction(transaction, 123n)).resolves.toEqual(signature)
    // One empty signature slot (count 1, 64 zero bytes) followed by the message.
    const sent = signAndSendTransactions.mock.calls[0]
    expect(Array.from(sent[0][0])).toEqual([1, ...new Array(64).fill(0), 9, 9, 9])
    expect(sent[1]).toEqual({ minContextSlot: 123 })
  })
})

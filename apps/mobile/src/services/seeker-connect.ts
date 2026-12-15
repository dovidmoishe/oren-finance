import { address as toAddress, getTransactionEncoder, type Address } from '@solana/kit'
import type { SeekerConnect } from '@solana-mobile/seeker-connect-react-native'
import { APP_IDENTITY, SOLANA_CHAIN } from './config'
import { detachedSignature, type WalletAdapter } from './wallet-service'

/** The parts of the Seeker Connect client Oren calls. Tests pass a fake. */
export type SeekerClient = Pick<
  typeof SeekerConnect,
  'configure' | 'walletAvailability' | 'restore' | 'connect' | 'signMessages' | 'signAndSendTransactions' | 'disconnect'
>

export interface SeekerSetup {
  /** True when this phone's wallet is a certified Seeker wallet, so Seeker Connect handles it. */
  certified: boolean
  /** The account the wallet authorized in an earlier session, if it is still held. */
  restoredAddress?: Address
}

/**
 * Configures Seeker Connect and asks which wallet a connection would reach. Anything short of a
 * certified Seeker wallet, including a build without the native module, keeps Mobile Wallet Adapter.
 */
export async function setUpSeekerConnect(client: SeekerClient): Promise<SeekerSetup> {
  try {
    await client.configure({ identity: APP_IDENTITY, chain: SOLANA_CHAIN })
    if ((await client.walletAvailability()) !== 'certified') return { certified: false }
    const restored = await client.restore()
    const restoredAddress = restored?.accounts[0]?.address
    return { certified: true, restoredAddress: restoredAddress ? toAddress(restoredAddress) : undefined }
  } catch (error) {
    console.warn('Seeker Connect is unavailable; using Mobile Wallet Adapter', error)
    return { certified: false }
  }
}

interface SeekerAdapterDeps {
  getMinContextSlot: () => Promise<bigint>
  /** Resolves once Oren is back in front of the wallet, so network calls are not paused. */
  waitForForeground: () => Promise<void>
}

/**
 * Wallet functions over Seeker Connect. Each call is its own short wallet session, and being
 * connected means holding the authorization `connect` returned.
 */
export function createSeekerConnectAdapter(
  client: SeekerClient,
  deps: SeekerAdapterDeps,
  restoredAddress?: Address,
): WalletAdapter {
  let account = restoredAddress

  async function connect() {
    const authorization = await client.connect()
    const first = authorization.accounts[0]
    if (!first) throw new Error('The wallet did not share an account.')
    account = toAddress(first.address)
    return { address: account }
  }

  function requireAccount() {
    if (!account) throw new Error('Connect your wallet first.')
    return account
  }

  return {
    connect,
    disconnect: async () => {
      account = undefined
      await client.disconnect()
    },
    signInWithMessage: async (buildMessage) => {
      const { address } = await connect()
      await deps.waitForForeground()
      const message = await buildMessage(address)
      const bytes = new TextEncoder().encode(message)
      const [signed] = await client.signMessages([address], [bytes])
      if (!signed) throw new Error('The wallet did not sign the message.')
      return { address, message, signature: detachedSignature(bytes, signed) }
    },
    signMessage: async (message) => {
      const [signed] = await client.signMessages([requireAccount()], [message])
      if (!signed) throw new Error('The wallet did not sign the message.')
      return signed
    },
    signAndSendTransaction: async (transaction, minContextSlot) => {
      const bytes = new Uint8Array(getTransactionEncoder().encode(transaction))
      // Slots fit well inside a double; the native bridge takes a number.
      const [signature] = await client.signAndSendTransactions([bytes], { minContextSlot: Number(minContextSlot) })
      if (!signature) throw new Error('The wallet did not send the transaction.')
      return signature
    },
    getMinContextSlot: deps.getMinContextSlot,
    currentAddress: () => account,
  }
}

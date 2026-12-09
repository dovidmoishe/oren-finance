import { getBase58Decoder, getBase64Encoder, getTransactionDecoder, type Address, type Transaction } from '@solana/kit'

/**
 * Mobile Wallet Adapter lives in React context, so a bridge component registers
 * its functions here. Stores call this service; screens never touch MWA directly.
 */
export interface WalletAdapter {
  connect: () => Promise<{ address: Address }>
  disconnect: () => Promise<void>
  /**
   * Authorizes, asks `buildMessage` for the text to sign (Privy's SIWS message, which needs
   * the address first), and signs it, all in one wallet session. Two back-to-back MWA
   * sessions get cancelled on Android, so this cannot be connect() then signMessage().
   */
  signInWithMessage: (
    buildMessage: (address: string) => Promise<string>,
  ) => Promise<{ address: string; message: string; signature: Uint8Array }>
  signMessage: (message: Uint8Array) => Promise<Uint8Array>
  signAndSendTransaction: (transaction: Transaction, minContextSlot: bigint) => Promise<Uint8Array>
  getMinContextSlot: () => Promise<bigint>
  currentAddress: () => Address | undefined
}

let adapter: WalletAdapter | undefined

export function registerWalletAdapter(next: WalletAdapter | undefined) {
  adapter = next
}

function requireAdapter(): WalletAdapter {
  if (!adapter) throw new Error('Wallet is not ready yet. Try again in a moment.')
  return adapter
}

export function currentWalletAddress() {
  return adapter?.currentAddress()
}

export async function connectWallet() {
  const account = await requireAdapter().connect()
  return account.address.toString()
}

export function disconnectWallet() {
  return requireAdapter().disconnect()
}

export function signInWithWalletMessage(buildMessage: (address: string) => Promise<string>) {
  return requireAdapter().signInWithMessage(buildMessage)
}

export function signWalletMessage(text: string) {
  return requireAdapter().signMessage(new TextEncoder().encode(text))
}

/** Signs and broadcasts an API-prepared base64 transaction; returns the base58 signature. */
export async function signAndSendPreparedTransaction(transactionBase64: string) {
  const wallet = requireAdapter()
  const transaction = getTransactionDecoder().decode(getBase64Encoder().encode(transactionBase64))
  const minContextSlot = await wallet.getMinContextSlot()
  const signature = await wallet.signAndSendTransaction(transaction, minContextSlot)
  return getBase58Decoder().decode(signature)
}

export function isWalletCancellation(error: unknown) {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error)
  const code = typeof error === 'object' && error && 'code' in error ? String(error.code) : ''
  return (
    code === 'ERROR_ASSOCIATION_CANCELLED' ||
    code === 'ERROR_AUTHORIZATION_FAILED' ||
    text.includes('CancellationException') ||
    text.includes('cancelled by user') ||
    text.includes('declined')
  )
}

import type { AuthAccount } from '@/types'

export type OAuthProvider = 'google' | 'apple'

/**
 * Privy lives in React context, so a bridge component registers these functions here
 * (the real SDK, or the demo stand-in when no Privy app id is configured). Stores call
 * the auth service; screens never touch Privy directly.
 */
export interface PrivyAdapter {
  /** False until the SDK has restored (or ruled out) a saved session. */
  isReady: () => boolean
  currentAccount: () => AuthAccount | undefined
  sendEmailCode: (email: string) => Promise<void>
  loginWithEmailCode: (email: string, code: string) => Promise<AuthAccount>
  loginWithOAuth: (provider: OAuthProvider) => Promise<AuthAccount>
  /** Privy issues the Sign In With Solana message (with its nonce) for this address. */
  generateSiwsMessage: (address: string) => Promise<string>
  /** `signature` is base64. */
  loginWithSiws: (message: string, signature: string) => Promise<AuthAccount>
  /** Creates the user's Privy Solana wallet and returns its address. */
  createEmbeddedWallet: () => Promise<string>
  /** Signs a wire-format transaction with the embedded wallet; does not broadcast. */
  signEmbeddedTransaction: (transaction: Uint8Array) => Promise<Uint8Array>
  getAccessToken: () => Promise<string | null>
  logout: () => Promise<void>
}

let adapter: PrivyAdapter | undefined
const listeners = new Set<() => void>()

export function registerPrivyAdapter(next: PrivyAdapter | undefined) {
  adapter = next
  for (const listener of listeners) listener()
}

/** Called whenever the bridge re-registers (SDK ready, user changed). */
export function onPrivyChange(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function privy(): PrivyAdapter {
  if (!adapter) throw new Error('Sign-in is still starting. Try again in a moment.')
  return adapter
}

export function privyReady() {
  return adapter?.isReady() ?? false
}

export function currentAccount() {
  return adapter?.currentAccount()
}

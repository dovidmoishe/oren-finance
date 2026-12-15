import { getBase64Decoder } from '@solana/kit'
import { currentAccount, onPrivyChange, privy, privyReady, type OAuthProvider } from './privy-service'
import { readJson, writeJson } from './storage'
import { isWalletCancellation, signInWithWalletMessage } from './wallet-service'
import type { AuthAccount, SetupStep } from '@/types'

/**
 * Every sign-in method ends in a Privy session, which is what the API trusts:
 * - email: Privy sends a 6-digit code;
 * - Google / Apple: Privy's OAuth flow in the system browser;
 * - wallet: the user's own wallet over MWA signs Privy's Sign In With Solana message.
 * Email and social accounts then get a Privy embedded Solana wallet as a setup step.
 */

export async function waitForAuthReady(timeoutMs = 10_000): Promise<AuthAccount | undefined> {
  if (privyReady()) return currentAccount()
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      stop()
      resolve(currentAccount())
    }, timeoutMs)
    const stop = onPrivyChange(() => {
      if (!privyReady()) return
      clearTimeout(timer)
      stop()
      resolve(currentAccount())
    })
  })
}

/**
 * Privy refuses a new login ("Already logged in") while it holds a session. That happens when
 * it restores a saved session after the app gave up waiting and showed the welcome screen, so
 * a fresh sign-in first ends whatever session is still there.
 */
async function endStaleSession() {
  if (currentAccount()) await privy().logout()
}

export async function sendEmailCode(email: string) {
  await endStaleSession()
  return privy().sendEmailCode(email.trim().toLowerCase())
}

export function verifyEmailCode(email: string, code: string) {
  return privy().loginWithEmailCode(email.trim().toLowerCase(), code.trim())
}

export async function signInWithProvider(provider: OAuthProvider) {
  await endStaleSession()
  return privy().loginWithOAuth(provider)
}

/** One MWA session: authorize, fetch Privy's SIWS message for that address, sign it. */
export async function signInWithWallet() {
  await endStaleSession()
  const signed = await signInWithWalletMessage((address) => privy().generateSiwsMessage(address))
  const account = await privy().loginWithSiws(signed.message, getBase64Decoder().decode(signed.signature))
  return { ...account, walletAddress: account.walletAddress ?? signed.address, walletKind: account.walletKind ?? 'mwa' }
}

/**
 * Privy state lands in React on the next render, so the adapter registered before a login
 * may still describe the signed-out user. Wait until it reports this user.
 */
async function waitForUser(userId: string, timeoutMs = 5_000) {
  if (currentAccount()?.userId === userId) return
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      stop()
      resolve()
    }, timeoutMs)
    const stop = onPrivyChange(() => {
      if (currentAccount()?.userId !== userId) return
      clearTimeout(timer)
      stop()
      resolve()
    })
  })
}

export async function createWallet(account: AuthAccount) {
  await waitForUser(account.userId)
  const walletAddress = await privy().createEmbeddedWallet()
  return { ...account, walletAddress, walletKind: 'embedded' as const }
}

export function signOut() {
  return privy().logout()
}

const setupKey = (userId: string) => `setup-step:${userId}`

/** Where this account is in first-run setup on this device; restored sessions without a record are done. */
export function readSetupStep(account: AuthAccount): SetupStep {
  return readJson<SetupStep>(setupKey(account.userId)) ?? (account.walletAddress ? 'done' : 'wallet')
}

/** A fresh sign-in on this device starts setup: wallet first if there is none yet. */
export function beginSetup(account: AuthAccount) {
  if (readJson<SetupStep>(setupKey(account.userId))) return
  saveSetupStep(account.userId, account.walletAddress ? 'notifications' : 'wallet')
}

export function saveSetupStep(userId: string, step: SetupStep) {
  writeJson(setupKey(userId), step)
}

/** True when the user backed out themselves, which is not a failure worth an error buzz. */
export function authCancelled(error: unknown) {
  return isWalletCancellation(error) || (error instanceof Error && /cancel/i.test(error.message))
}

export function authErrorMessage(error: unknown) {
  if (isWalletCancellation(error)) return 'You closed the wallet before signing in.'
  const text = error instanceof Error ? error.message : ''
  if (/cancel/i.test(text)) return 'Sign-in was cancelled.'
  if (/invalid.*code|code.*invalid|incorrect/i.test(text)) return 'That code did not work. Check it and try again.'
  if (/network|fetch/i.test(text)) return 'No connection. Check your internet and try again.'
  return text || 'Something went wrong. Try again.'
}

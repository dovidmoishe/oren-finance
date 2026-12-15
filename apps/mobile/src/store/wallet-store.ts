import { create } from 'zustand'
import {
  authCancelled,
  authErrorMessage,
  beginSetup,
  createWallet,
  readSetupStep,
  saveSetupStep,
  sendEmailCode,
  signInWithProvider,
  signInWithWallet,
  signOut,
  verifyEmailCode,
  waitForAuthReady,
} from '@/services/auth-service'
import { disconnectWallet } from '@/services/wallet-service'
import { haptic } from '@/services/haptics'
import { privyReady, type OAuthProvider } from '@/services/privy-service'
import type { AuthAccount, AuthStatus, LoginMethod, SetupStep, WalletKind } from '@/types'

interface WalletState {
  status: AuthStatus
  account?: AuthAccount
  /** Convenience copies of the account's wallet; most screens only need these. */
  address?: string
  kind?: WalletKind
  setup: SetupStep
  /** Which sign-in button is working, so only that one shows a spinner. */
  pending?: LoginMethod | 'code' | 'wallet-setup'
  error?: string

  restore: () => Promise<void>
  sendCode: (email: string) => Promise<boolean>
  verifyCode: (email: string, code: string) => Promise<void>
  signInWithProvider: (provider: OAuthProvider) => Promise<void>
  signInWithWallet: () => Promise<void>
  createWallet: () => Promise<void>
  advanceSetup: (step: SetupStep) => void
  disconnect: () => Promise<void>
  clearError: () => void
}

/** How long a slow Privy restore can still sign the user in after the welcome screen shows. */
const LATE_RESTORE_MS = 60_000

export const useWalletStore = create<WalletState>((set, get) => {
  const signedIn = (account: AuthAccount) => {
    set({
      status: 'signed-in',
      account,
      address: account.walletAddress,
      kind: account.walletKind,
      setup: readSetupStep(account),
      pending: undefined,
      error: undefined,
    })
  }

  const attempt = async (pending: NonNullable<WalletState['pending']>, run: () => Promise<AuthAccount>) => {
    set({ pending, error: undefined, status: 'signing-in' })
    try {
      const account = await run()
      haptic.success()
      beginSetup(account)
      signedIn(account)
    } catch (error) {
      if (!authCancelled(error)) haptic.error()
      set({ status: 'signed-out', pending: undefined, error: authErrorMessage(error) })
    }
  }

  return {
    status: 'restoring',
    setup: 'done',

    async restore() {
      const account = await waitForAuthReady()
      if (account) return signedIn(account)
      set({ status: 'signed-out' })
      if (privyReady()) return
      // Privy is still restoring after the splash gave up: take the session if it arrives,
      // unless the user has already started signing in.
      const late = await waitForAuthReady(LATE_RESTORE_MS)
      if (late && get().status === 'signed-out' && !get().pending) signedIn(late)
    },

    async sendCode(email) {
      set({ pending: 'email', error: undefined })
      try {
        await sendEmailCode(email)
        set({ pending: undefined })
        return true
      } catch (error) {
        haptic.error()
        set({ pending: undefined, error: authErrorMessage(error) })
        return false
      }
    },

    verifyCode: (email, code) => attempt('code', () => verifyEmailCode(email, code)),
    signInWithProvider: (provider) => attempt(provider, () => signInWithProvider(provider)),
    signInWithWallet: () => attempt('wallet', signInWithWallet),

    async createWallet() {
      const account = get().account
      if (!account || account.walletAddress) return
      set({ pending: 'wallet-setup', error: undefined })
      try {
        const next = await createWallet(account)
        saveSetupStep(next.userId, 'notifications')
        // Setup stays on the wallet step so the screen can show the new wallet before moving on.
        set({ account: next, address: next.walletAddress, kind: next.walletKind, pending: undefined })
      } catch (error) {
        set({ pending: undefined, error: authErrorMessage(error) })
      }
    },

    advanceSetup(step) {
      const account = get().account
      if (account) saveSetupStep(account.userId, step)
      set({ setup: step })
    },

    async disconnect() {
      const kind = get().kind
      set({
        status: 'signed-out',
        account: undefined,
        address: undefined,
        kind: undefined,
        setup: 'done',
        error: undefined,
      })
      await signOut().catch(() => undefined)
      if (kind === 'mwa') await disconnectWallet().catch(() => undefined)
    },

    clearError: () => set({ error: undefined }),
  }
})

import {
  PrivyProvider,
  useEmbeddedSolanaWallet,
  useLoginWithEmail,
  useLoginWithOAuth,
  useLoginWithSiws,
  usePrivy,
} from '@privy-io/expo'
import { useEffect, type ReactNode } from 'react'
import { toAuthAccount } from '@/components/auth/privy-account'
import { PRIVY_APP_ID, PRIVY_CLIENT_ID, SIGN_IN_DOMAIN, SOLANA_CHAIN } from '@/services/config'
import { registerPrivyAdapter } from '@/services/privy-service'

/** Privy wraps the app; the bridge registers its hooks with the Privy service. */
export function PrivyRoot({ children }: { children: ReactNode }) {
  if (!PRIVY_APP_ID) return children
  return (
    <PrivyProvider
      appId={PRIVY_APP_ID}
      clientId={PRIVY_CLIENT_ID}
      // Oren creates the wallet as its own onboarding step, so the user sees it happen.
      config={{ embedded: { solana: { createOnLogin: 'off' } } }}
    >
      <PrivyBridge />
      {children}
    </PrivyProvider>
  )
}

function PrivyBridge() {
  const { user, isReady, getAccessToken, logout, refreshUser } = usePrivy()
  const email = useLoginWithEmail()
  const oauth = useLoginWithOAuth()
  const siws = useLoginWithSiws()
  const solana = useEmbeddedSolanaWallet()

  useEffect(() => {
    const required = <T,>(value: T | undefined | null, message: string): T => {
      if (value == null) throw new Error(message)
      return value
    }
    registerPrivyAdapter({
      isReady: () => isReady,
      currentAccount: () => (user ? toAuthAccount(user) : undefined),
      async sendEmailCode(address) {
        await email.sendCode({ email: address })
      },
      async loginWithEmailCode(address, code) {
        return toAuthAccount(required(await email.loginWithCode({ email: address, code }), 'That code did not work.'))
      },
      async loginWithOAuth(provider) {
        return toAuthAccount(required(await oauth.login({ provider }), 'Sign-in was cancelled.'))
      },
      async generateSiwsMessage(address) {
        const { message } = await siws.generateMessage({
          wallet: { address },
          from: { domain: SIGN_IN_DOMAIN, uri: `https://${SIGN_IN_DOMAIN}` },
          chain: SOLANA_CHAIN,
        })
        return message
      },
      async loginWithSiws(message, signature) {
        const signedIn = await siws.login({
          message,
          signature,
          wallet: { walletClientType: 'mobile-wallet-adapter', connectorType: 'mobile_wallet_adapter' },
        })
        return toAuthAccount(signedIn)
      },
      async createEmbeddedWallet() {
        const create = required(solana.create, 'Your account is still loading. Try again in a moment.')
        required(await create(), 'We could not create your wallet.')
        // The provider does not carry the address; read it back from the refreshed user.
        const { user: refreshed } = await refreshUser()
        return required(toAuthAccount(refreshed).walletAddress, 'We could not read your new wallet.')
      },
      async signEmbeddedTransaction(transaction) {
        const wallet = required(solana.wallets?.[0], 'Your Oren wallet is not ready yet.')
        const provider = await wallet.getProvider()
        const { signedTransaction } = await provider.request({ method: 'signTransaction', params: { transaction } })
        return signedTransaction
      },
      getAccessToken,
      logout,
    })
    return () => registerPrivyAdapter(undefined)
  }, [user, isReady, getAccessToken, logout, refreshUser, email, oauth, siws, solana])

  return null
}

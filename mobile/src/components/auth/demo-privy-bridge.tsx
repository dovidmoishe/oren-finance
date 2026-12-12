import { getBase58Decoder } from '@solana/kit'
import { useEffect } from 'react'
import { readJson, removeKey, writeJson } from '@/services/storage'
import { registerPrivyAdapter } from '@/services/privy-service'
import type { AuthAccount } from '@/types'

const KEY = 'demo-auth-account'

/**
 * Stand-in for Privy when no app id is configured, so onboarding runs on a simulator.
 * Any 6-digit code works and no real wallet is created; the app labels this as demo data.
 */
export function DemoPrivyBridge() {
  useEffect(() => {
    let account = readJson<AuthAccount>(KEY)
    const save = (next: AuthAccount | undefined) => {
      account = next
      if (next) writeJson(KEY, next)
      else removeKey(KEY)
      return next
    }
    const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
    const demoUser = (email?: string): AuthAccount => ({ userId: `demo-${Date.now()}`, email })

    registerPrivyAdapter({
      isReady: () => true,
      currentAccount: () => account,
      async sendEmailCode() {
        await pause(700)
      },
      async loginWithEmailCode(email, code) {
        await pause(700)
        if (!/^\d{6}$/.test(code)) throw new Error('That code did not work. Check it and try again.')
        return save(demoUser(email))!
      },
      async loginWithOAuth(provider) {
        await pause(900)
        return save(demoUser(provider === 'apple' ? 'you@icloud.com' : 'you@gmail.com'))!
      },
      async generateSiwsMessage(address) {
        return `oren.finance wants you to sign in with your Solana account:\n${address}\n\nDemo sign-in. This does not move funds.`
      },
      async loginWithSiws(message) {
        const address = message.split('\n')[1]
        return save({ userId: `demo-${address}`, walletAddress: address, walletKind: 'mwa' })!
      },
      async createEmbeddedWallet() {
        await pause(1400)
        const bytes = new Uint8Array(32)
        crypto.getRandomValues(bytes)
        const walletAddress = getBase58Decoder().decode(bytes)
        save({ ...account!, walletAddress, walletKind: 'embedded' })
        return walletAddress
      },
      async signEmbeddedTransaction() {
        throw new Error('Demo accounts cannot sign real transactions.')
      },
      getAccessToken: async () => null,
      async logout() {
        save(undefined)
      },
    })
    return () => registerPrivyAdapter(undefined)
  }, [])
  return null
}

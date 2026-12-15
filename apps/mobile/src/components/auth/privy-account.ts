import { getUserEmbeddedSolanaWallet, type User } from '@privy-io/expo'
import type { AuthAccount } from '@/types'

/** Reduces a Privy user to the account the app uses. The embedded wallet wins over a linked one. */
export function toAuthAccount(user: User): AuthAccount {
  const embedded = getUserEmbeddedSolanaWallet(user)
  const linked = user.linked_accounts.find(
    (account) => account.type === 'wallet' && account.chain_type === 'solana' && account !== embedded,
  )
  const emailAccount = user.linked_accounts.find(
    (account) => account.type === 'email' || account.type === 'google_oauth' || account.type === 'apple_oauth',
  )
  const email =
    emailAccount && 'address' in emailAccount
      ? emailAccount.address
      : emailAccount && 'email' in emailAccount
        ? (emailAccount.email ?? undefined)
        : undefined
  return {
    userId: user.id,
    email: email ?? undefined,
    walletAddress: embedded?.address ?? (linked && 'address' in linked ? linked.address : undefined),
    walletKind: embedded ? 'embedded' : linked ? 'mwa' : undefined,
  }
}

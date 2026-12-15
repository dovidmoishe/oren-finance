/** Shapes the mobile client owns. Shared API shapes stay in the files copied from apps/web/types. */

export type ThemePreference = 'light' | 'dark' | 'system'

/** How the user proved who they are. Every method ends in a Privy session. */
export type LoginMethod = 'email' | 'google' | 'apple' | 'wallet'

/** `embedded`: a Privy wallet Oren creates; `mwa`: the user's own wallet over Mobile Wallet Adapter. */
export type WalletKind = 'embedded' | 'mwa'

/** The signed-in Privy user, reduced to what the app needs. */
export interface AuthAccount {
  userId: string
  email?: string
  /** Solana wallet that signs trades; missing until an embedded wallet is created. */
  walletAddress?: string
  walletKind?: WalletKind
}

export type AuthStatus = 'restoring' | 'signed-out' | 'signing-in' | 'signed-in'

/** Steps after sign-in that every new account goes through once. */
export type SetupStep = 'wallet' | 'notifications' | 'done'

export type PriceAlertDirection = 'above' | 'below'

export type PriceAlertState = 'active' | 'triggered' | 'failed'

/** One email alert from `/me/price-alerts`, on one token variant of a stock. */
export interface PriceAlert {
  id: string
  assetId: string
  mint: string
  ticker: string
  /** Token symbol the alert watches, e.g. NVDAx. */
  variant: string
  direction: PriceAlertDirection
  /** USD target as a decimal string. */
  target: string
  state: PriceAlertState
}

export interface PriceAlertList {
  /** False when this account cannot use alerts, e.g. no verified email. */
  enabled: boolean
  /** Mints of the requested stock that can carry an alert. */
  variants: string[]
  alerts: PriceAlert[]
}

export interface CreatePriceAlertRequest {
  assetId: string
  ticker: string
  mint: string
  direction: PriceAlertDirection
  target: string
}

/** Lifecycle of one wallet-signed trade, keyed by executionId. */
export type TradeSigningStatus = 'review' | 'signing' | 'submitted' | 'confirmed' | 'failed'

export interface TradeSigningState {
  executionId: string
  status: TradeSigningStatus
  signature?: string
  error?: string
  /** Broadcast, but the API has not recorded it yet; `retryConfirm` tries again without the wallet. */
  confirmError?: string
}

export interface StarterPrompt {
  id: string
  label: string
  prompt: string
}

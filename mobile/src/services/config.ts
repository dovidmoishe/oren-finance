/** Runtime configuration read once from Expo public env vars. */
const rawApiUrl = process.env.EXPO_PUBLIC_OREN_API_URL?.trim()

export const API_BASE_URL = rawApiUrl || 'http://10.0.2.2:3000/api'

/**
 * Demo mode serves local fixtures so the UI runs on an emulator without the API.
 * It is on when explicitly requested or when no API URL is configured.
 */
export const DEMO_MODE = process.env.EXPO_PUBLIC_OREN_DEMO === '1' || !rawApiUrl

export const APP_IDENTITY = {
  name: 'Oren',
  uri: 'https://oren.finance',
  icon: 'favicon.ico',
} as const

export const SIGN_IN_DOMAIN = 'oren.finance'

/**
 * Privy app and mobile client ids (Privy dashboard → App settings → Clients). Both are
 * public. Without them the app signs in against a local demo stand-in instead.
 */
export const PRIVY_APP_ID = process.env.EXPO_PUBLIC_PRIVY_APP_ID?.trim() || undefined
export const PRIVY_CLIENT_ID = process.env.EXPO_PUBLIC_PRIVY_CLIENT_ID?.trim() || undefined
export const PRIVY_ENABLED = Boolean(PRIVY_APP_ID)

/** Chain for Sign In With Solana and wallet sessions; matches the default cluster. */
export const SOLANA_CHAIN = DEMO_MODE ? 'solana:devnet' : 'solana:mainnet'

export const SOLANA_RPC_URL =
  process.env.EXPO_PUBLIC_SOLANA_RPC_URL?.trim() ||
  (DEMO_MODE ? 'https://api.devnet.solana.com' : 'https://api.mainnet-beta.solana.com')

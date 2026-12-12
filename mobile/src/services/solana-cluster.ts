import { createSolanaDevnet, createSolanaMainnet } from '@wallet-ui/core'
import { DEMO_MODE, SOLANA_RPC_URL } from './config'

/**
 * The one cluster the app signs on. Live trades are prepared for mainnet, so the
 * wallet is fixed to mainnet; only demo mode (local fixtures) uses devnet. There
 * is no picker and nothing persisted, so a missing RPC URL can never fall back
 * to another network.
 */
export const APP_CLUSTER = DEMO_MODE
  ? createSolanaDevnet({ label: 'Devnet', url: SOLANA_RPC_URL })
  : createSolanaMainnet({ label: 'Mainnet', url: SOLANA_RPC_URL })

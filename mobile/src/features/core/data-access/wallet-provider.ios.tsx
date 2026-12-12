import type { ReactNode } from 'react'

/** iOS has no Mobile Wallet Adapter; the preview wallet in wallet-bridge.ios needs no provider. */
export function WalletProvider({ children }: { children: ReactNode }) {
  return children
}

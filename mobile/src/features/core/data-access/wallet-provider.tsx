import { MobileWalletProvider, type AppIdentity } from '@wallet-ui/react-native-kit'
import type { ReactNode } from 'react'
import { APP_IDENTITY } from '@/services/config'
import { APP_CLUSTER } from '@/services/solana-cluster'

const identity: AppIdentity = APP_IDENTITY

/** Android: Mobile Wallet Adapter. iOS has its own file, since MWA is Android-only. */
export function WalletProvider({ children }: { children: ReactNode }) {
  return (
    <MobileWalletProvider cluster={APP_CLUSTER} identity={identity}>
      {children}
    </MobileWalletProvider>
  )
}

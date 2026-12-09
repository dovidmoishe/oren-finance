import { MobileWalletProvider, type AppIdentity } from '@wallet-ui/react-native-kit'
import type { ReactNode } from 'react'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { APP_IDENTITY } from '@/services/config'

const identity: AppIdentity = APP_IDENTITY

/** Android: Mobile Wallet Adapter. iOS has its own file, since MWA is Android-only. */
export function WalletProvider({ children }: { children: ReactNode }) {
  const { cluster } = useAppCluster()
  return (
    <MobileWalletProvider cluster={cluster} identity={identity}>
      {children}
    </MobileWalletProvider>
  )
}

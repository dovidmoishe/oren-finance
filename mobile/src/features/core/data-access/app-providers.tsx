import { QueryClientProvider } from '@tanstack/react-query'
import { HeroUINativeProvider } from 'heroui-native/provider'
import { View } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { KeyboardProvider } from 'react-native-keyboard-controller'
import type { PropsWithChildren, ReactNode } from 'react'

import { ClusterProvider } from '@/features/cluster/data-access/cluster-provider'
import { createClusterProps } from '@/features/cluster/data-access/create-cluster-props'
import { WalletProvider } from '@/features/core/data-access/wallet-provider'
import { DemoPrivyBridge } from '@/components/auth/demo-privy-bridge'
import { PrivyRoot } from '@/components/auth/privy-bridge'
import { PRIVY_ENABLED } from '@/services/config'
import { ShellUiThemeStatusBar } from '@/features/shell/ui/shell-ui-theme-status-bar'
import { queryClient } from '@/store/query-client'

const clusterConfig = createClusterProps()

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
        <HeroUINativeProvider config={{ devInfo: { stylingPrinciples: false } }}>
          <QueryClientProvider client={queryClient}>
            <ClusterProvider store={clusterConfig.store}>
              <AppWalletProviders>
                {PRIVY_ENABLED ? (
                  <PrivyRoot>{children}</PrivyRoot>
                ) : (
                  <>
                    <DemoPrivyBridge />
                    {children}
                  </>
                )}
              </AppWalletProviders>
            </ClusterProvider>
          </QueryClientProvider>
        </HeroUINativeProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  )
}

function AppWalletProviders({ children }: PropsWithChildren) {
  return (
    <WalletProvider>
      <View className="flex-1 bg-background">
        {children}
        <ShellUiThemeStatusBar />
      </View>
    </WalletProvider>
  )
}

import { Drawer } from 'expo-router/drawer'
import { useEffect } from 'react'
import { DrawerContent } from '@/components/drawer/drawer-content'
import { useColors } from '@/components/ui/use-colors'
import { useAgentStore } from '@/store/agent-store'
import { usePortfolio } from '@/store/portfolio-queries'
import { useWalletStore } from '@/store/wallet-store'

export default function DrawerLayout() {
  const colors = useColors()
  const address = useWalletStore((s) => s.address)
  const initializeAgent = useAgentStore((s) => s.initialize)
  // Loading the portfolio also points the home screen widget at your holdings.
  usePortfolio(address)

  useEffect(() => {
    if (address) initializeAgent(address)
  }, [address, initializeAgent])

  return (
    <Drawer
      drawerContent={(props) => <DrawerContent {...props} />}
      screenOptions={{
        headerShadowVisible: false,
        headerTitleAlign: 'center',
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.foreground,
        headerTitleStyle: { fontFamily: 'Onest', fontWeight: '600' },
        drawerStyle: { backgroundColor: colors.background, width: 300 },
        sceneStyle: { backgroundColor: colors.background },
        swipeEdgeWidth: 48,
      }}
    >
      <Drawer.Screen name="index" options={{ headerShown: false }} />
      <Drawer.Screen name="chat/[threadId]" options={{ headerShown: false }} />
      <Drawer.Screen name="portfolio" options={{ title: 'Portfolio' }} />
      <Drawer.Screen name="alerts" options={{ title: 'Alerts' }} />
      <Drawer.Screen name="settings" options={{ title: 'Settings' }} />
    </Drawer>
  )
}

import { Drawer } from 'expo-router/drawer'
import { useEffect } from 'react'
import { useWindowDimensions } from 'react-native'
import { DrawerContent } from '@/components/drawer/drawer-content'
import { useColors } from '@/components/ui/use-colors'
import { useAgentStore } from '@/store/agent-store'
import { useTradeStore } from '@/store/trade-store'
import { usePortfolio } from '@/store/portfolio-queries'
import { useWalletStore } from '@/store/wallet-store'

export default function DrawerLayout() {
  const colors = useColors()
  const { width } = useWindowDimensions()
  const address = useWalletStore((s) => s.address)
  const initializeAgent = useAgentStore((s) => s.initialize)
  const flushConfirms = useTradeStore((s) => s.flushConfirms)
  // Loading the portfolio also points the home screen widget at your holdings.
  usePortfolio(address)

  useEffect(() => {
    if (!address) return
    initializeAgent(address)
    // Trades broadcast before a crash or a dropped connection still reach the API.
    void flushConfirms()
  }, [address, initializeAgent, flushConfirms])

  return (
    <Drawer
      drawerContent={(props) => <DrawerContent {...props} />}
      screenOptions={{
        headerShadowVisible: false,
        headerTitleAlign: 'center',
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.foreground,
        headerTitleStyle: { fontFamily: 'Onest', fontWeight: '600' },
        // Like a chat app's sidebar: the whole screen slides right to reveal it, the part
        // left showing dims and closes it on tap, and a swipe from anywhere opens it.
        // The drawer's pan already fails on vertical movement, so scrolling a reply never opens it.
        drawerType: 'slide',
        drawerStyle: { backgroundColor: colors.background, width: Math.min(width * 0.84, 380) },
        overlayColor: 'rgba(0, 0, 0, 0.28)',
        sceneStyle: { backgroundColor: colors.background },
        swipeEdgeWidth: width,
        swipeMinDistance: 24,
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

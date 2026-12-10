import { Drawer } from 'expo-router/drawer'
import { useEffect } from 'react'
import { useWindowDimensions } from 'react-native'
import { DrawerContent } from '@/components/drawer/drawer-content'
import { DrawerScene } from '@/components/drawer/drawer-scene'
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
      // Headers live inside DrawerScene so they slide with the screen card.
      screenLayout={({ options, children }) => (
        <DrawerScene title={options.headerShown === false ? undefined : options.title}>{children}</DrawerScene>
      )}
      screenOptions={{
        header: () => null,
        // Like the ChatGPT app: the sidebar waits behind the screen, which slides right as a
        // rounded card; tapping the part still showing closes it, and a swipe from anywhere
        // opens it. The drawer's pan fails on vertical movement, so scrolling never opens it.
        drawerType: 'back',
        drawerStyle: { backgroundColor: colors.background, width: Math.min(width * 0.82, 380) },
        overlayColor: 'transparent',
        // Transparent so the sidebar shows past the card's rounded corners.
        sceneStyle: { backgroundColor: 'transparent' },
        swipeEdgeWidth: width,
        swipeMinDistance: 24,
      }}
    >
      <Drawer.Screen name="index" options={{ headerShown: false }} />
      <Drawer.Screen name="chat/[threadId]" options={{ headerShown: false }} />
      <Drawer.Screen name="portfolio" options={{ title: 'Portfolio' }} />
      <Drawer.Screen name="alerts" options={{ title: 'Alerts' }} />
      <Drawer.Screen name="strategies" options={{ title: 'Strategies' }} />
      <Drawer.Screen name="settings" options={{ title: 'Settings' }} />
    </Drawer>
  )
}

import '../global.css'

import * as SplashScreen from 'expo-splash-screen'
import * as SystemUI from 'expo-system-ui'
import * as Linking from 'expo-linking'
import { useRouter } from 'expo-router'
import { Stack } from 'expo-router/stack'
import { useEffect, useRef } from 'react'
import { AppProviders } from '@/features/core/data-access/app-providers'
import { WalletBridge } from '@/components/wallet-bridge'
import { AppError } from '@/components/app-error'
import { useColors } from '@/components/ui/use-colors'
import { useThemeStore } from '@/store/theme-store'
import { useWalletStore } from '@/store/wallet-store'

/** Any screen that throws while rendering shows this instead of a blank app. */
export { AppError as ErrorBoundary }

// Keep the splash up while Privy restores a saved session, so nobody sees the welcome screen flash.
SplashScreen.preventAutoHideAsync().catch(() => undefined)

export default function RootLayout() {
  const hydrateTheme = useThemeStore((s) => s.hydrate)
  useEffect(() => hydrateTheme(), [hydrateTheme])

  return (
    <AppProviders>
      <WalletBridge />
      <RootStack />
    </AppProviders>
  )
}

function RootStack() {
  const colors = useColors()
  const status = useWalletStore((s) => s.status)
  const setup = useWalletStore((s) => s.setup)
  const restore = useWalletStore((s) => s.restore)
  const signedIn = status === 'signed-in'
  const ready = signedIn && setup === 'done'
  useReplayEarlyLink(ready)

  useEffect(() => {
    void restore()
  }, [restore])
  useEffect(() => {
    if (status !== 'restoring') SplashScreen.hideAsync().catch(() => undefined)
  }, [status])

  // Keep the window behind the edge-to-edge system bars in step with the theme.
  useEffect(() => {
    if (colors.background) SystemUI.setBackgroundColorAsync(colors.background).catch(() => undefined)
  }, [colors.background])
  return (
    <Stack
      screenOptions={{
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.foreground,
        headerTitleStyle: { fontFamily: 'Familjen Grotesk', fontWeight: '600' },
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      {/* Signed in and set up: the app. Signed in mid-setup: /setup. Signed out: sign-in screens. */}
      <Stack.Protected guard={ready}>
        <Stack.Screen name="(drawer)" options={{ headerShown: false }} />
        <Stack.Screen name="stock/[assetId]" options={{ headerShown: false }} />
        <Stack.Screen name="playbook/[versionId]" options={{ title: 'Playbook', headerBackTitle: 'Back' }} />
        <Stack.Screen name="playbook/try/[testId]" options={{ title: 'Try on history', headerBackTitle: 'Back' }} />
        <Stack.Screen name="agent/[runId]" options={{ title: 'Agent', headerBackTitle: 'Back' }} />
        <Stack.Screen name="ask" options={{ headerShown: false }} />
        <Stack.Screen
          name="share/[assetId]"
          options={{
            presentation: 'formSheet',
            sheetAllowedDetents: 'fitToContents',
            sheetGrabberVisible: true,
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="review/[executionId]"
          options={{
            title: 'Review trade',
            presentation: 'formSheet',
            sheetAllowedDetents: 'fitToContents',
            sheetGrabberVisible: true,
            headerShown: false,
          }}
        />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && setup !== 'done'}>
        <Stack.Screen name="setup" options={{ headerShown: false, animation: 'fade', gestureEnabled: false }} />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="(onboarding)" options={{ headerShown: false, animation: 'fade' }} />
      </Stack.Protected>
    </Stack>
  )
}

/**
 * A widget tap on a cold start lands before the saved session restores, while the stock
 * route is still guarded, so the router drops it. Open that stock once the app is ready.
 */
function useReplayEarlyLink(ready: boolean) {
  const router = useRouter()
  const url = Linking.useLinkingURL()
  const missed = useRef<string | null>(null)

  useEffect(() => {
    if (url && !ready) missed.current = url
  }, [url, ready])
  useEffect(() => {
    if (!ready || !missed.current) return
    const assetId = Linking.parse(missed.current).path?.match(/^stock\/([^/]+)$/)?.[1]
    missed.current = null
    if (assetId) router.push({ pathname: '/stock/[assetId]', params: { assetId } })
  }, [ready, router])
}

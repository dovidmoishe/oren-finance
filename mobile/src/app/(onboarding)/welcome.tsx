import { Platform, View, useWindowDimensions } from 'react-native'
import { useRouter } from 'expo-router'
import Animated, { FadeInDown } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Mail, Wallet } from 'lucide-react-native'
import { AppleMark, GoogleMark } from '@/components/onboarding/brand-marks'
import { Scene, SceneGlass, SCENES } from '@/components/onboarding/scene'
import { Button } from '@/components/ui/button'
import { DemoBadge } from '@/components/ui/demo-badge'
import { Mascot } from '@/components/ui/mascot'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { PRIVY_ENABLED } from '@/services/config'
import { useWalletStore } from '@/store/wallet-store'

const isIOS = Platform.OS === 'ios'

export default function WelcomeScreen() {
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const router = useRouter()
  const colors = useColors()
  const pending = useWalletStore((s) => s.pending)
  const error = useWalletStore((s) => s.error)
  const signInWithProvider = useWalletStore((s) => s.signInWithProvider)
  const signInWithWallet = useWalletStore((s) => s.signInWithWallet)
  const busy = Boolean(pending)

  return (
    <View className="flex-1 bg-background">
      <Scene source={SCENES.valley} height={height * 0.5}>
        {/* A moment of the product in the quiet sky: one question, one answer. */}
        <View className="flex-1 justify-center gap-3 px-5" style={{ paddingTop: insets.top }}>
          <Animated.View entering={FadeInDown.delay(250).duration(500)} className="self-end">
            <SceneGlass radius={22} className="px-4 py-3">
              <Text className="text-[15px] font-medium text-foreground">What is moving NVDA today?</Text>
            </SceneGlass>
          </Animated.View>
          <Animated.View entering={FadeInDown.delay(1000).duration(500)} className="w-[86%] self-start">
            <SceneGlass radius={22} className="flex-row items-center gap-2.5 py-3 pl-2.5 pr-4">
              <Mascot size={28} />
              <View className="flex-1">
                <Text className="text-[15px] leading-5 text-foreground">
                  Pulling up the price, chart and news. Want a quote after?
                </Text>
              </View>
            </SceneGlass>
          </Animated.View>
        </View>
        {!PRIVY_ENABLED ? (
          <View className="absolute left-5" style={{ top: insets.top + 8 }}>
            <DemoBadge />
          </View>
        ) : null}
      </Scene>

      <View className="flex-1 justify-between px-6" style={{ paddingBottom: insets.bottom + 12 }}>
        <View className="gap-2 px-1">
          <Text className="font-display text-[32px] font-bold leading-[36px] tracking-tight text-foreground">
            Stocks, in a chat.
          </Text>
          <Text className="text-[16px] leading-6 text-muted">
            Ask about any stock. Buy from a wallet only you approve.
          </Text>
        </View>

        <View className="gap-2.5">
          {error ? <Text className="px-1 pb-1 text-[14px] text-negative">{error}</Text> : null}
          {isIOS ? (
            <Button
              icon={<AppleMark size={19} color={colors.inkForeground} />}
              loading={pending === 'apple'}
              disabled={busy}
              onPress={() => void signInWithProvider('apple')}
            >
              Continue with Apple
            </Button>
          ) : (
            // Seeker and other Android wallets sign in over Mobile Wallet Adapter.
            <Button
              icon={<Wallet size={19} color={colors.inkForeground} />}
              loading={pending === 'wallet'}
              disabled={busy}
              onPress={() => void signInWithWallet()}
            >
              Connect Seeker wallet
            </Button>
          )}
          <Button
            variant="secondary"
            icon={<GoogleMark size={18} />}
            loading={pending === 'google'}
            disabled={busy}
            onPress={() => void signInWithProvider('google')}
          >
            Continue with Google
          </Button>
          <Button
            variant="ghost"
            icon={<Mail size={18} color={colors.foreground} />}
            disabled={busy}
            onPress={() => router.push('/email')}
          >
            Continue with email
          </Button>
        </View>
      </View>
    </View>
  )
}

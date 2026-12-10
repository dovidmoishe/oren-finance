import { useState } from 'react'
import { Pressable, View, useWindowDimensions } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import * as Haptics from 'expo-haptics'
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { BellRing, Check, Copy, Wallet } from 'lucide-react-native'
import { cn } from 'heroui-native/utils'
import { Scene, SceneGlass, SCENES } from '@/components/onboarding/scene'
import { Button } from '@/components/ui/button'
import { Mascot } from '@/components/ui/mascot'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { shortAddress } from '@/lib/format'
import { PRIVY_ENABLED } from '@/services/config'
import { requestNotificationPermission } from '@/services/notifications-service'
import { useWalletStore } from '@/store/wallet-store'

/** First-run setup: create the wallet (email and social accounts), then price alerts. */
export default function SetupScreen() {
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const setup = useWalletStore((s) => s.setup)
  const kind = useWalletStore((s) => s.kind)
  const disconnect = useWalletStore((s) => s.disconnect)
  const onWalletStep = setup === 'wallet'
  // Wallet sign-ins arrive with their own wallet, so they only see the alerts step.
  const total = kind === 'mwa' ? 1 : 2
  const index = onWalletStep ? 1 : total

  return (
    <View className="flex-1 bg-background">
      <Scene source={onWalletStep ? SCENES.garden : SCENES.lake} height={height * 0.42} focus="right">
        <View className="flex-row items-center justify-between px-4" style={{ paddingTop: insets.top + 6 }}>
          <SceneGlass radius={18} className="h-9 flex-row items-center gap-1.5 px-3.5">
            {Array.from({ length: total }, (_, i) => (
              <View
                key={i}
                className={cn('h-1.5 rounded-full', i < index ? 'w-5 bg-foreground' : 'w-1.5 bg-foreground/25')}
              />
            ))}
          </SceneGlass>
          <SceneGlass radius={18} className="h-9">
            <Pressable
              accessibilityRole="button"
              onPress={() => void disconnect()}
              className="h-9 justify-center px-3.5 active:opacity-60"
            >
              <Text className="text-[14px] font-medium text-foreground">Sign out</Text>
            </Pressable>
          </SceneGlass>
        </View>
        {!onWalletStep ? <AlertPreview /> : null}
      </Scene>

      <View className="flex-1 px-6" style={{ paddingBottom: insets.bottom + 12 }}>
        {onWalletStep ? <WalletStep /> : <AlertsStep />}
      </View>
    </View>
  )
}

function WalletStep() {
  const colors = useColors()
  const address = useWalletStore((s) => s.address)
  const pending = useWalletStore((s) => s.pending === 'wallet-setup')
  const error = useWalletStore((s) => s.error)
  const createWallet = useWalletStore((s) => s.createWallet)
  const advanceSetup = useWalletStore((s) => s.advanceSetup)
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    if (!address) return
    await Clipboard.setStringAsync(address)
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <View className="flex-1 justify-between">
      <Animated.View entering={FadeInDown.duration(400)} className="gap-2 px-1">
        <Text className="font-display text-[28px] font-bold tracking-tight text-foreground">
          {address ? 'Your wallet is ready' : 'Your Oren wallet'}
        </Text>
        <Text className="text-[16px] leading-6 text-muted">
          {address ? 'Your stocks and dollars live here.' : 'You hold it. Nothing moves without you.'}
          {!PRIVY_ENABLED && !address ? ' Demo: a preview address with no funds.' : ''}
        </Text>
      </Animated.View>

      <Animated.View
        entering={FadeIn.duration(400)}
        className="gap-4 rounded-[24px] border border-border bg-panel-subtle p-5"
      >
        <View className="flex-row items-center gap-3">
          <Mascot size={40} />
          <View className="flex-1">
            <Text className="text-[16px] font-semibold text-foreground">Oren wallet</Text>
            <Text className="font-money text-[15px] text-muted">
              {address ? shortAddress(address) : pending ? 'Creating' : 'Not created yet'}
            </Text>
          </View>
          {address ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Copy wallet address"
              onPress={() => void copy()}
              className="size-10 items-center justify-center rounded-full bg-background active:opacity-60"
            >
              {copied ? <Check size={18} color={colors.foreground} /> : <Copy size={17} color={colors.foreground} />}
            </Pressable>
          ) : null}
        </View>
        <View className="flex-row items-center gap-2">
          <View className={cn('size-5 items-center justify-center rounded-full', address ? 'bg-ink' : 'bg-border')}>
            {address ? <Check size={12} color={colors.inkForeground} strokeWidth={3} /> : null}
          </View>
          <Text className="text-[14px] text-muted">{address ? 'Ready on Solana' : 'Solana'}</Text>
        </View>
      </Animated.View>

      <View className="gap-2">
        {error ? <Text className="px-1 text-[14px] text-negative">{error}</Text> : null}
        {address ? (
          <Button onPress={() => advanceSetup('notifications')}>Continue</Button>
        ) : (
          <Button
            icon={<Wallet size={19} color={colors.inkForeground} />}
            loading={pending}
            onPress={() => void createWallet()}
          >
            {pending ? 'Making your wallet' : 'Create my wallet'}
          </Button>
        )}
      </View>
    </View>
  )
}

function AlertsStep() {
  const colors = useColors()
  const advanceSetup = useWalletStore((s) => s.advanceSetup)
  const [asking, setAsking] = useState(false)

  const enable = async () => {
    setAsking(true)
    await requestNotificationPermission().catch(() => false)
    setAsking(false)
    advanceSetup('done')
  }

  return (
    <View className="flex-1 justify-between">
      <Animated.View entering={FadeInDown.duration(400)} className="gap-2 px-1">
        <Text className="font-display text-[28px] font-bold tracking-tight text-foreground">Know when it moves</Text>
        <Text className="text-[16px] leading-6 text-muted">Set a price. Oren tells you when it gets there.</Text>
      </Animated.View>
      <View className="gap-1">
        <Button
          icon={<BellRing size={19} color={colors.inkForeground} />}
          loading={asking}
          onPress={() => void enable()}
        >
          Turn on alerts
        </Button>
        <Button variant="ghost" onPress={() => advanceSetup('done')}>
          Not now
        </Button>
      </View>
    </View>
  )
}

/** What an alert looks like, floating over the scene. No made-up prices (brand rule). */
function AlertPreview() {
  return (
    <View className="flex-1 justify-center px-4">
      <Animated.View entering={FadeInDown.delay(250).duration(500)}>
        <SceneGlass radius={24} className="flex-row items-center gap-3 p-3.5">
          <View className="size-10 items-center justify-center rounded-[11px] bg-background">
            <Mascot size={30} />
          </View>
          <View className="flex-1">
            <View className="flex-row justify-between">
              <Text className="text-[14px] font-semibold text-foreground">Oren</Text>
              <Text className="text-[13px] text-muted">now</Text>
            </View>
            <Text className="text-[14px] leading-5 text-foreground" numberOfLines={2}>
              Your NVDA alert hit. Tap to see the price.
            </Text>
          </View>
        </SceneGlass>
      </Animated.View>
    </View>
  )
}

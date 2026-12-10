import type { ComponentType } from 'react'
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import Animated, { FadeInDown, FadeOut, LinearTransition } from 'react-native-reanimated'
import { useKeyboardState } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ChartLine, PieChart, ShoppingBag, Zap } from 'lucide-react-native'
import { MarketTiles } from '@/components/home/market-tiles'
import { Scene, SCENES } from '@/components/onboarding/scene'
import { DemoBadge } from '@/components/ui/demo-badge'
import { Mascot } from '@/components/ui/mascot'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { haptic } from '@/services/haptics'

type Icon = ComponentType<{ size?: number; color?: string }>

const STARTERS: { id: string; icon: Icon; label: string; prompt: string }[] = [
  { id: 'moving', icon: Zap, label: "What's moving?", prompt: 'Which stocks are moving the most today, and why?' },
  { id: 'nvda', icon: ChartLine, label: 'NVDA today', prompt: 'How is NVDA doing today?' },
  { id: 'portfolio', icon: PieChart, label: 'My portfolio', prompt: 'Show my portfolio and what is driving it.' },
  { id: 'buy', icon: ShoppingBag, label: 'Buy $25 of Apple', prompt: 'Buy $25 of AAPL' },
]

/** The valley at the top, a greeting in its mist, today's market in tiles, and a few ways to start. */
export function ChatEmptyState({ bottomInset, onPick }: { bottomInset: number; onPick: (prompt: string) => void }) {
  const { height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const colors = useColors()
  // While typing, the market tiles step aside so the greeting and starters sit just above the
  // composer instead of under it.
  const typing = useKeyboardState((state) => state.isVisible)
  const keyboard = useKeyboardState((state) => state.height)
  const lift = typing ? Math.max(0, keyboard - insets.bottom) : 0

  return (
    <ScrollView
      className="flex-1"
      contentContainerStyle={{ flexGrow: 1, paddingBottom: bottomInset + lift + 8 }}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      <Scene source={SCENES.valley} height={height * 0.32}>
        <View className="absolute left-5" style={{ top: insets.top + 64 }}>
          <DemoBadge />
        </View>
      </Scene>
      <View className="-mt-20 flex-1 justify-between gap-6">
        <Animated.View entering={FadeInDown.duration(450)} className="flex-row items-end gap-3 px-5">
          <Mascot size={40} />
          <Text className="flex-1 font-display text-[26px] font-bold leading-[30px] tracking-tight text-foreground">
            What are we{'\n'}looking at?
          </Text>
        </Animated.View>

        {typing ? null : (
          <Animated.View exiting={FadeOut.duration(150)} entering={FadeInDown.duration(260)}>
            <MarketTiles />
          </Animated.View>
        )}

        <Animated.View layout={LinearTransition.duration(260)} className="flex-row flex-wrap gap-2 px-4">
          {STARTERS.map((s, i) => (
            <Animated.View key={s.id} entering={FadeInDown.delay(320 + i * 50).duration(360)}>
              <Pressable
                accessibilityRole="button"
                onPress={() => onPick(s.prompt)}
                onPressIn={haptic.tap}
                className="flex-row items-center gap-2 rounded-[14px] border border-border bg-panel px-3 py-2.5 active:bg-panel-subtle"
              >
                <s.icon size={14} color={colors.brand} />
                <Text className="text-[14px] font-medium text-foreground">{s.label}</Text>
              </Pressable>
            </Animated.View>
          ))}
        </Animated.View>
      </View>
    </ScrollView>
  )
}

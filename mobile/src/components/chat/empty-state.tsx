import type { ComponentType } from 'react'
import { Pressable, View, useWindowDimensions } from 'react-native'
import Animated, { FadeInDown } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ArrowUpRight, ChartLine, PieChart, ShoppingBag, Zap } from 'lucide-react-native'
import { Scene, SCENES } from '@/components/onboarding/scene'
import { DemoBadge } from '@/components/ui/demo-badge'
import { Mascot } from '@/components/ui/mascot'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'

type Icon = ComponentType<{ size?: number; color?: string }>

const STARTERS: { id: string; icon: Icon; label: string; prompt: string }[] = [
  { id: 'nvda', icon: ChartLine, label: 'How is NVDA doing?', prompt: 'How is NVDA doing today?' },
  {
    id: 'moving',
    icon: Zap,
    label: "What's moving today?",
    prompt: 'Which stocks are moving the most today, and why?',
  },
  { id: 'portfolio', icon: PieChart, label: 'Check my portfolio', prompt: 'Show my portfolio and what is driving it.' },
  { id: 'buy', icon: ShoppingBag, label: 'Buy $25 of Apple', prompt: 'Buy $25 of AAPL' },
]

/** The valley at the top, a greeting in its mist, and a few ways to start. */
export function ChatEmptyState({ bottomInset, onPick }: { bottomInset: number; onPick: (prompt: string) => void }) {
  const { height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const colors = useColors()

  return (
    <View className="flex-1" style={{ paddingBottom: bottomInset }}>
      <Scene source={SCENES.valley} height={height * 0.4}>
        <View className="absolute left-5" style={{ top: insets.top + 64 }}>
          <DemoBadge />
        </View>
      </Scene>
      <View className="-mt-16 flex-1 justify-between">
        <Animated.View entering={FadeInDown.duration(450)} className="gap-3 px-6">
          <Mascot size={36} />
          <Text className="text-[26px] font-semibold leading-[30px] tracking-tight text-foreground">
            What are we{'\n'}looking at?
          </Text>
        </Animated.View>
        <View className="px-3 pb-2">
          {STARTERS.map((s, i) => (
            <Animated.View key={s.id} entering={FadeInDown.delay(120 + i * 60).duration(380)}>
              <Pressable
                accessibilityRole="button"
                onPress={() => onPick(s.prompt)}
                className="flex-row items-center gap-3 rounded-[14px] px-3 py-2 active:bg-panel-subtle"
              >
                <View className="size-8 items-center justify-center rounded-[10px] bg-brand-soft">
                  <s.icon size={15} color={colors.brand} />
                </View>
                <Text className="flex-1 text-[15px] text-foreground">{s.label}</Text>
                <ArrowUpRight size={15} color={colors.muted} />
              </Pressable>
            </Animated.View>
          ))}
        </View>
      </View>
    </View>
  )
}

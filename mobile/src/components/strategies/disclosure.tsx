import { useState, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated'
import { ChevronDown } from 'lucide-react-native'
import { cn } from 'heroui-native/utils'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { haptic } from '@/services/haptics'

/** Rows of a grouped list that open in place, so detail is there without crowding the screen. */
export function DisclosureGroup({ children }: { children: ReactNode }) {
  return (
    <Animated.View layout={LinearTransition.duration(220)} className="overflow-hidden rounded-[22px] bg-panel-subtle">
      {children}
    </Animated.View>
  )
}

export function Disclosure({
  title,
  detail,
  first,
  children,
}: {
  title: string
  /** A short value on the right, such as a count. */
  detail?: string
  first?: boolean
  children: ReactNode
}) {
  const colors = useColors()
  const [open, setOpen] = useState(false)
  return (
    <Animated.View layout={LinearTransition.duration(220)} className={cn(!first && 'border-t border-border')}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPressIn={haptic.tap}
        onPress={() => setOpen((value) => !value)}
        className="min-h-14 flex-row items-center gap-3 px-4 active:opacity-60"
      >
        <Text className="flex-1 text-[16px] font-medium text-foreground">{title}</Text>
        {detail ? <Text className="font-money text-[14px] tabular-nums text-muted">{detail}</Text> : null}
        <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
          <ChevronDown size={18} color={colors.muted} />
        </View>
      </Pressable>
      {open ? (
        <Animated.View entering={FadeIn.duration(180)} className="gap-3 px-4 pb-4">
          {children}
        </Animated.View>
      ) : null}
    </Animated.View>
  )
}

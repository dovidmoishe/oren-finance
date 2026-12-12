import type { ComponentType } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useRouter } from 'expo-router'
import Animated, { FadeInDown } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ChevronLeft } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { haptic } from '@/services/haptics'

export interface FloatingAction {
  label: string
  icon: ComponentType<{ size?: number; color?: string; strokeWidth?: number }>
  onPress: () => void
}

/** Space a scrolling screen leaves at its end so the floating bar never covers the last row. */
export function useFloatingBarSpace() {
  return useSafeAreaInsets().bottom + 96
}

/**
 * The floating controls at the foot of a top-level screen: a round Back that returns to the
 * chat, and the screen's main actions in one pill. These screens open from the sidebar, so
 * without it the only way back is the menu.
 */
export function FloatingBar({ actions = [], docked = false }: { actions?: FloatingAction[]; docked?: boolean }) {
  const router = useRouter()
  const colors = useColors()
  const insets = useSafeAreaInsets()
  return (
    <Animated.View
      entering={FadeInDown.duration(320)}
      pointerEvents="box-none"
      className={
        docked
          ? 'flex-row items-center justify-between bg-background px-5 pt-2'
          : 'absolute inset-x-0 bottom-0 flex-row items-center justify-between px-5'
      }
      style={{ paddingBottom: insets.bottom + 12 }}
    >
      <View style={styles.lift} className="h-14 w-14 rounded-full bg-background dark:bg-panel">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to chat"
          onPressIn={haptic.tap}
          onPress={() => router.navigate('/')}
          className="flex-1 items-center justify-center rounded-full active:opacity-70"
        >
          <ChevronLeft size={24} color={colors.foreground} strokeWidth={2.4} />
        </Pressable>
      </View>
      {actions.length ? (
        <View style={styles.lift} className="h-14 flex-row items-center rounded-full bg-background px-2 dark:bg-panel">
          {actions.map(({ label, icon: Icon, onPress }) => (
            <Pressable
              key={label}
              accessibilityRole="button"
              onPressIn={haptic.tap}
              onPress={onPress}
              className="h-11 flex-row items-center gap-2 rounded-full px-3.5 active:bg-panel-subtle"
            >
              <Icon size={20} color={colors.foreground} strokeWidth={2.4} />
              <Text className="text-[16px] font-semibold text-foreground">{label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  // A wide, soft lift like the reference: the bar floats over content rather than sitting on it.
  lift: { boxShadow: '0 8px 28px rgba(0, 0, 0, 0.10), 0 1px 3px rgba(0, 0, 0, 0.06)' },
})

import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { useNavigation } from 'expo-router'
import { useDrawerProgress } from 'expo-router/drawer'
import { DrawerActions } from 'expo-router/react-navigation'
import Animated, { interpolate, useAnimatedStyle } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Menu } from 'lucide-react-native'
import { IconButton } from '@/components/ui/icon-button'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'

/** Corner radius of the screen card once the sidebar is fully open, close to the phone's own corners. */
const OPEN_RADIUS = 32

/**
 * Wraps every sidebar screen. As the sidebar opens, the screen becomes a card that slides
 * aside over it: its corners round, a hairline edge appears and it dims slightly.
 * Screens with a title get a compact header inside the card, so it moves with it.
 */
export function DrawerScene({ title, children }: { title?: string; children: ReactNode }) {
  const progress = useDrawerProgress()
  const colors = useColors()

  const card = useAnimatedStyle(() => ({ borderRadius: interpolate(progress.value, [0, 1], [0, OPEN_RADIUS]) }))
  const edge = useAnimatedStyle(() => ({
    borderRadius: interpolate(progress.value, [0, 1], [0, OPEN_RADIUS]),
    opacity: progress.value,
  }))
  const dim = useAnimatedStyle(() => ({ opacity: interpolate(progress.value, [0, 1], [0, 0.06]) }))

  return (
    <Animated.View className="flex-1 overflow-hidden bg-background" style={card}>
      {title ? <ScreenHeader title={title} /> : null}
      <View className="flex-1">{children}</View>
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: colors.foreground }, dim]}
      />
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border }, edge]}
      />
    </Animated.View>
  )
}

function ScreenHeader({ title }: { title: string }) {
  const navigation = useNavigation()
  const insets = useSafeAreaInsets()
  const colors = useColors()
  return (
    <View className="flex-row items-center px-2 pb-1" style={{ paddingTop: insets.top + 4 }}>
      <IconButton label="Open menu" onPress={() => navigation.dispatch(DrawerActions.openDrawer())}>
        <Menu size={20} color={colors.foreground} />
      </IconButton>
      <Text className="flex-1 text-center text-[16px] font-semibold text-foreground">{title}</Text>
      <View className="size-10" />
    </View>
  )
}

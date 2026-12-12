import { Pressable, View } from 'react-native'
import { useNavigation } from 'expo-router'
import { DrawerActions } from 'expo-router/react-navigation'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ArrowLeft, Menu, SquarePen } from 'lucide-react-native'
import { Glass } from 'oren-glass'
import { useGlassTint } from '@/components/ui/glass-theme'
import { Mascot } from '@/components/ui/mascot'
import { Text } from '@/components/ui/text'
import { haptic } from '@/services/haptics'

export const CHAT_HEADER_HEIGHT = 56

/**
 * Floating glass controls over the thread; messages scroll underneath. With `onBack` (a chat
 * pushed over another screen) the leading button goes back instead of opening the menu.
 */
export function ChatHeader({
  target,
  onNewChat,
  onBack,
}: {
  target?: number
  onNewChat: () => void
  onBack?: () => void
}) {
  const insets = useSafeAreaInsets()
  const navigation = useNavigation()
  const glass = useGlassTint()

  return (
    <View
      pointerEvents="box-none"
      className="absolute inset-x-0 top-0 flex-row items-center justify-between px-3"
      style={{ paddingTop: insets.top + 6 }}
    >
      {onBack ? (
        <GlassButton target={target} label="Back" onPress={onBack}>
          <ArrowLeft size={18} color={glass.icon} />
        </GlassButton>
      ) : (
        <GlassButton target={target} label="Open menu" onPress={() => navigation.dispatch(DrawerActions.openDrawer())}>
          <Menu size={18} color={glass.icon} />
        </GlassButton>
      )}
      {/* Like a Messages thread: the contact's avatar over their name. */}
      <View pointerEvents="none" className="items-center gap-0.5 pt-1">
        <Mascot size={28} />
        <Text className="text-[11px] font-medium text-foreground">Oren</Text>
      </View>
      <GlassButton target={target} label="New chat" onPress={onNewChat}>
        <SquarePen size={17} color={glass.icon} />
      </GlassButton>
    </View>
  )
}

function GlassButton({
  target,
  label,
  onPress,
  children,
}: {
  target?: number
  label: string
  onPress: () => void
  children: React.ReactNode
}) {
  const glass = useGlassTint()
  return (
    <Glass
      target={target}
      radius={20}
      tint={glass.tint}
      edge={glass.edge}
      elevation={glass.elevation}
      rim={glass.rim}
      className="size-10"
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        onPressIn={haptic.tap}
        className="size-10 items-center justify-center active:opacity-60"
      >
        {children}
      </Pressable>
    </Glass>
  )
}

import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { useRouter, usePathname } from 'expo-router'
import { useDrawerProgress, useDrawerStatus, type DrawerContentComponentProps } from 'expo-router/drawer'
import Animated, { interpolate, useAnimatedStyle } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { haptic } from '@/services/haptics'
import { Bell, PieChart, Route, Search, SquarePen, X } from 'lucide-react-native'
import { useStrategyAccess } from '@/store/strategies-queries'
import { cn } from 'heroui-native/utils'
import { Fade } from '@/components/ui/fade'
import { IconButton } from '@/components/ui/icon-button'
import { Text, TextInput } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { useAgentStore } from '@/store/agent-store'
import { useWalletStore } from '@/store/wallet-store'
import { groupThreads } from './thread-groups'

type Icon = ComponentType<{ size?: number; color?: string }>
type Href = '/' | '/portfolio' | '/alerts' | '/strategies' | '/settings'

/** How far left the sidebar starts, so it drifts into place as the screen card slides off it. */
const PARALLAX = 56
const FOOTER_HEIGHT = 76

/**
 * The sidebar, laid out like the ChatGPT app's: a title with search, a few places, chats
 * grouped by day, and a floating new chat button beside the account.
 */
export function DrawerContent({ navigation }: DrawerContentComponentProps) {
  const router = useRouter()
  const pathname = usePathname()
  const insets = useSafeAreaInsets()
  const colors = useColors()
  const status = useDrawerStatus()
  const progress = useDrawerProgress()
  // Strategies are open to a few accounts first, so the entry shows only for them.
  const strategiesOpen = useStrategyAccess().data === true
  const recentThreads = useAgentStore((s) => s.recentThreads)
  const activeThread = useAgentStore((s) => s.threadId)
  const newChat = useAgentStore((s) => s.newChat)
  const address = useWalletStore((s) => s.address)
  const [searching, setSearching] = useState(false)
  const [query, setQuery] = useState('')
  const groups = useMemo(() => groupThreads(recentThreads, query), [recentThreads, query])

  // Closing the sidebar ends a search, adjusted during render rather than in an effect.
  const [seenStatus, setSeenStatus] = useState(status)
  if (seenStatus !== status) {
    setSeenStatus(status)
    if (status === 'closed') {
      setSearching(false)
      setQuery('')
    }
  }

  // A light tick when the sidebar settles open.
  const wasOpen = useRef(false)
  useEffect(() => {
    if (status === 'open' && !wasOpen.current) haptic.select()
    wasOpen.current = status === 'open'
  }, [status])

  // The sidebar drifts in from slightly left and brightens as the screen card slides off it.
  const parallax = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 1], [0.2, 1]),
    transform: [{ translateX: interpolate(progress.value, [0, 1], [-PARALLAX, 0]) }],
  }))

  const go = (href: Href) => {
    navigation.closeDrawer()
    router.navigate(href)
  }
  const startChat = () => {
    newChat()
    go('/')
  }
  const endSearch = () => {
    setSearching(false)
    setQuery('')
  }

  return (
    <Animated.View className="flex-1 bg-background" style={[{ paddingTop: insets.top + 6 }, parallax]}>
      {searching ? (
        <View className="h-12 flex-row items-center gap-2 px-3">
          <View className="h-11 flex-1 flex-row items-center gap-2 rounded-[14px] bg-panel-subtle px-3">
            <Search size={16} color={colors.muted} />
            <TextInput
              autoFocus
              value={query}
              onChangeText={setQuery}
              placeholder="Search chats"
              placeholderTextColor={colors.muted}
              returnKeyType="search"
              accessibilityLabel="Search chats"
              className="h-11 flex-1 text-[15px] text-foreground"
            />
          </View>
          <IconButton label="Close search" onPress={endSearch}>
            <X size={19} color={colors.foreground} />
          </IconButton>
        </View>
      ) : (
        <View className="h-12 flex-row items-center justify-between pl-5 pr-3">
          <Text className="font-display text-[26px] font-bold tracking-tight text-foreground">Oren</Text>
          <IconButton label="Search chats" onPress={() => setSearching(true)}>
            <Search size={20} color={colors.foreground} />
          </IconButton>
        </View>
      )}

      <ScrollView
        className="flex-1"
        contentContainerClassName="px-2 pt-3"
        contentContainerStyle={{ paddingBottom: FOOTER_HEIGHT + insets.bottom + 16 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        {searching ? null : (
          <>
            <NavItem
              icon={PieChart}
              label="Portfolio"
              active={pathname === '/portfolio'}
              onPress={() => go('/portfolio')}
            />
            <NavItem icon={Bell} label="Alerts" active={pathname === '/alerts'} onPress={() => go('/alerts')} />
            {strategiesOpen ? (
              <NavItem
                icon={Route}
                label="Strategies"
                active={pathname === '/strategies'}
                onPress={() => go('/strategies')}
              />
            ) : null}
            <View className="mx-3 my-3 h-px bg-border" />
          </>
        )}

        {groups.length === 0 ? (
          <Text className="px-3 pt-2 text-[15px] text-muted">
            {query ? 'No chats match that.' : 'Your chats show up here.'}
          </Text>
        ) : (
          groups.map((group) => (
            <View key={group.label} className="pb-3">
              <Text className="px-3 pb-1 pt-1 text-[15px] font-semibold text-foreground">{group.label}</Text>
              {group.threads.map((thread) => (
                <Pressable
                  key={thread.id}
                  accessibilityRole="button"
                  onPressIn={haptic.tap}
                  onPress={() => {
                    navigation.closeDrawer()
                    router.navigate({ pathname: '/chat/[threadId]', params: { threadId: thread.id } })
                  }}
                  className={cn(
                    'rounded-[12px] px-3 py-2.5 active:bg-default',
                    thread.id === activeThread && pathname.startsWith('/chat/') && 'bg-default',
                  )}
                >
                  <Text numberOfLines={1} className="text-[16px] text-foreground">
                    {thread.title}
                  </Text>
                </Pressable>
              ))}
            </View>
          ))
        )}
      </ScrollView>

      {/* The list fades out under a floating new chat button and the account. */}
      <View pointerEvents="box-none" className="absolute inset-x-0 bottom-0">
        <Fade edge="bottom" height={FOOTER_HEIGHT + insets.bottom + 24} color={colors.background} />
        <View
          pointerEvents="box-none"
          className="flex-row items-center justify-between px-4"
          style={{ paddingBottom: insets.bottom + 14 }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New chat"
            onPress={startChat}
            onPressIn={haptic.tap}
            className="h-12 flex-row items-center gap-2 rounded-full bg-ink px-5 active:opacity-80"
          >
            <SquarePen size={17} color={colors.inkForeground} />
            <Text className="text-[16px] font-semibold text-ink-foreground">Chat</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Settings"
            onPress={() => go('/settings')}
            onPressIn={haptic.tap}
            className="size-11 items-center justify-center rounded-full bg-brand-soft active:opacity-70"
          >
            <Text className="font-money text-[13px] font-semibold text-brand-text">
              {address ? address.slice(0, 2).toUpperCase() : 'O'}
            </Text>
          </Pressable>
        </View>
      </View>
    </Animated.View>
  )
}

function NavItem({
  icon: Icon,
  label,
  active,
  onPress,
}: {
  icon: Icon
  label: string
  active: boolean
  onPress: () => void
}) {
  const colors = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      onPressIn={haptic.tap}
      className={cn('flex-row items-center gap-3.5 rounded-[12px] px-3 py-3 active:bg-default', active && 'bg-default')}
    >
      <Icon size={21} color={colors.foreground} />
      <Text className="text-[17px] text-foreground">{label}</Text>
    </Pressable>
  )
}

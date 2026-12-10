import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { useRouter, usePathname } from 'expo-router'
import { useDrawerStatus, type DrawerContentComponentProps } from 'expo-router/drawer'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { Bell, PieChart, Search, Settings, SquarePen, X } from 'lucide-react-native'
import { cn } from 'heroui-native/utils'
import { Mascot } from '@/components/ui/mascot'
import { Text, TextInput } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { shortAddress } from '@/lib/format'
import { useAgentStore } from '@/store/agent-store'
import { useWalletStore } from '@/store/wallet-store'
import { groupThreads } from './thread-groups'

type Icon = ComponentType<{ size?: number; color?: string }>
type Href = '/' | '/portfolio' | '/alerts' | '/settings'

/**
 * The sidebar, laid out like a chat app's: search and new chat on top, a few places,
 * chats grouped by day, and the account at the bottom.
 */
export function DrawerContent({ navigation }: DrawerContentComponentProps) {
  const router = useRouter()
  const pathname = usePathname()
  const insets = useSafeAreaInsets()
  const colors = useColors()
  const status = useDrawerStatus()
  const recentThreads = useAgentStore((s) => s.recentThreads)
  const activeThread = useAgentStore((s) => s.threadId)
  const newChat = useAgentStore((s) => s.newChat)
  const address = useWalletStore((s) => s.address)
  const [query, setQuery] = useState('')
  const groups = useMemo(() => groupThreads(recentThreads, query), [recentThreads, query])

  // Closing the sidebar forgets the search, adjusted during render rather than in an effect.
  const [seenStatus, setSeenStatus] = useState(status)
  if (seenStatus !== status) {
    setSeenStatus(status)
    if (status === 'closed') setQuery('')
  }

  // A light tick when the sidebar settles open, as the content slides away.
  const wasOpen = useRef(false)
  useEffect(() => {
    if (status === 'open' && !wasOpen.current) void Haptics.selectionAsync()
    wasOpen.current = status === 'open'
  }, [status])

  const go = (href: Href) => {
    navigation.closeDrawer()
    router.navigate(href)
  }
  const startChat = () => {
    newChat()
    go('/')
  }
  const inChat = pathname === '/' || pathname.startsWith('/chat/')

  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom }}>
      <View className="flex-row items-center gap-2 px-3">
        <View className="h-11 flex-1 flex-row items-center gap-2 rounded-[14px] bg-panel-subtle px-3">
          <Search size={16} color={colors.muted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search chats"
            placeholderTextColor={colors.muted}
            returnKeyType="search"
            accessibilityLabel="Search chats"
            className="h-11 flex-1 text-[15px] text-foreground"
          />
          {query ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setQuery('')}>
              <X size={15} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="New chat"
          onPress={startChat}
          className="size-11 items-center justify-center rounded-[14px] active:bg-default"
        >
          <SquarePen size={19} color={colors.foreground} />
        </Pressable>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerClassName="px-2 pb-6 pt-3"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        {query ? null : (
          <View className="mb-2 gap-0.5">
            <NavItem label="Oren" active={inChat && !activeThread} onPress={startChat} leading={<Mascot size={22} />} />
            <NavItem
              icon={PieChart}
              label="Portfolio"
              active={pathname === '/portfolio'}
              onPress={() => go('/portfolio')}
            />
            <NavItem icon={Bell} label="Alerts" active={pathname === '/alerts'} onPress={() => go('/alerts')} />
          </View>
        )}

        {groups.length === 0 ? (
          <Text className="px-3 pt-3 text-[14px] text-muted">
            {query ? 'No chats match that.' : 'Your chats show up here.'}
          </Text>
        ) : (
          groups.map((group) => (
            <View key={group.label} className="pt-3">
              <Text className="px-3 pb-1.5 text-[12px] font-semibold text-muted">{group.label}</Text>
              {group.threads.map((thread) => (
                <Pressable
                  key={thread.id}
                  accessibilityRole="button"
                  onPress={() => {
                    navigation.closeDrawer()
                    router.navigate({ pathname: '/chat/[threadId]', params: { threadId: thread.id } })
                  }}
                  className={cn(
                    'rounded-[12px] px-3 py-2.5 active:bg-default',
                    thread.id === activeThread && inChat && 'bg-default',
                  )}
                >
                  <Text numberOfLines={1} className="text-[15px] text-foreground">
                    {thread.title}
                  </Text>
                </Pressable>
              ))}
            </View>
          ))
        )}
      </ScrollView>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Settings"
        onPress={() => go('/settings')}
        className={cn(
          'mx-2 mb-1 flex-row items-center gap-3 rounded-[14px] px-2.5 py-2 active:bg-default',
          pathname === '/settings' && 'bg-default',
        )}
      >
        <View className="size-9 items-center justify-center rounded-full bg-brand-soft">
          <Text className="font-money text-[12px] font-semibold text-brand-text">
            {address ? address.slice(0, 2).toUpperCase() : 'O'}
          </Text>
        </View>
        <Text numberOfLines={1} className="flex-1 font-money text-[15px] font-medium text-foreground">
          {address ? shortAddress(address) : 'Settings'}
        </Text>
        <Settings size={18} color={colors.muted} />
      </Pressable>
    </View>
  )
}

function NavItem({
  icon: Icon,
  leading,
  label,
  active,
  onPress,
}: {
  icon?: Icon
  leading?: React.ReactNode
  label: string
  active: boolean
  onPress: () => void
}) {
  const colors = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className={cn('flex-row items-center gap-3 rounded-[12px] px-3 py-2.5 active:bg-default', active && 'bg-default')}
    >
      <View className="w-[22px] items-center">
        {leading ?? (Icon ? <Icon size={19} color={colors.foreground} /> : null)}
      </View>
      <Text className="text-[16px] font-medium text-foreground">{label}</Text>
    </Pressable>
  )
}

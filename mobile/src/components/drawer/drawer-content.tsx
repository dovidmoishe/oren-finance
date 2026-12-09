import { Pressable, ScrollView, View } from 'react-native'
import { Text } from '@/components/ui/text'
import { useRouter, usePathname } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { DrawerContentComponentProps } from 'expo-router/drawer'
import { Bell, MessageSquare, PieChart, Settings, SquarePen } from 'lucide-react-native'
import { cn } from 'heroui-native/utils'
import type { ComponentType } from 'react'
import { Mascot } from '@/components/ui/mascot'
import { useColors } from '@/components/ui/use-colors'
import { relativeTime, shortAddress } from '@/lib/format'
import { useAgentStore } from '@/store/agent-store'
import { useWalletStore } from '@/store/wallet-store'

type Icon = ComponentType<{ size?: number; color?: string }>

export function DrawerContent({ navigation }: DrawerContentComponentProps) {
  const router = useRouter()
  const pathname = usePathname()
  const insets = useSafeAreaInsets()
  const colors = useColors()
  const recentThreads = useAgentStore((s) => s.recentThreads)
  const activeThread = useAgentStore((s) => s.threadId)
  const newChat = useAgentStore((s) => s.newChat)
  const address = useWalletStore((s) => s.address)

  const go = (href: '/' | '/portfolio' | '/alerts' | '/settings') => {
    navigation.closeDrawer()
    router.navigate(href)
  }

  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>
      <View className="flex-row items-center justify-between px-4 py-3">
        <View className="flex-row items-center gap-2">
          <Mascot size={28} />
          <Text className="text-lg font-semibold text-foreground">Oren</Text>
        </View>
      </View>

      <View className="gap-0.5 px-2">
        <NavItem
          icon={SquarePen}
          label="New chat"
          active={pathname === '/' && !activeThread}
          onPress={() => {
            newChat()
            go('/')
          }}
        />
        <NavItem
          icon={PieChart}
          label="Portfolio"
          active={pathname === '/portfolio'}
          onPress={() => go('/portfolio')}
        />
        <NavItem icon={Bell} label="Alerts" active={pathname === '/alerts'} onPress={() => go('/alerts')} />
      </View>

      <Text className="px-4 pb-1 pt-5 text-xs font-medium uppercase tracking-wider text-muted">Chats</Text>
      <ScrollView className="flex-1" contentContainerClassName="px-2 pb-4">
        {recentThreads.length === 0 ? (
          <Text className="px-3 py-2 text-sm text-muted">Your chats show up here.</Text>
        ) : (
          recentThreads.map((thread) => (
            <Pressable
              key={thread.id}
              accessibilityRole="button"
              onPress={() => {
                navigation.closeDrawer()
                router.navigate({ pathname: '/chat/[threadId]', params: { threadId: thread.id } })
              }}
              className={cn(
                'flex-row items-center gap-3 rounded-xl px-3 py-2.5 active:bg-default',
                thread.id === activeThread && (pathname === '/' || pathname.startsWith('/chat/')) && 'bg-default',
              )}
            >
              <MessageSquare size={16} color={colors.muted} />
              <Text numberOfLines={1} className="flex-1 text-sm text-foreground">
                {thread.title}
              </Text>
              <Text className="text-xs text-muted">{relativeTime(thread.updatedAt)}</Text>
            </Pressable>
          ))
        )}
      </ScrollView>

      <View className="border-t border-border px-2 pt-2">
        <NavItem
          icon={Settings}
          label={address ? shortAddress(address) : 'Settings'}
          active={pathname === '/settings'}
          onPress={() => go('/settings')}
        />
      </View>
    </View>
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
      className={cn('flex-row items-center gap-3 rounded-xl px-3 py-2.5 active:bg-default', active && 'bg-default')}
    >
      <Icon size={18} color={colors.foreground} />
      <Text className="text-base text-foreground">{label}</Text>
    </Pressable>
  )
}

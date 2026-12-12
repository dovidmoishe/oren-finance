import { Pressable, View } from 'react-native'
import Animated, { FadeInDown, FadeOut } from 'react-native-reanimated'
import { X } from 'lucide-react-native'
import { AgentAvatar } from '@/components/agents/agent-avatar'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { haptic } from '@/services/haptics'
import type { AgentTag } from '@/types'

/** The user's agents above the composer, to tag one in the message. */
export function AgentPicker({ agents, onPick }: { agents: AgentTag[]; onPick: (agent: AgentTag) => void }) {
  return (
    <Animated.View
      entering={FadeInDown.duration(180)}
      exiting={FadeOut.duration(120)}
      className="mb-2 overflow-hidden rounded-[20px] border border-border bg-panel py-1"
    >
      <Text className="px-4 pb-1 pt-2 text-[12px] font-semibold text-muted">Ask one of your agents</Text>
      {agents.map((agent) => (
        <Pressable
          key={agent.id}
          accessibilityRole="button"
          accessibilityLabel={`Tag ${agent.name}`}
          onPress={() => onPick(agent)}
          className="min-h-12 flex-row items-center gap-3 px-4 active:bg-default"
        >
          <AgentAvatar name={agent.name} seed={agent.id} size={28} />
          <Text numberOfLines={1} className="flex-1 text-[16px] text-foreground">
            {agent.name}
          </Text>
        </Pressable>
      ))}
    </Animated.View>
  )
}

/** The tagged agent, shown over the composer until it is removed or a new chat starts. */
export function AgentChip({ agent, onRemove }: { agent: AgentTag; onRemove?: () => void }) {
  const colors = useColors()
  return (
    <View className="flex-row items-center gap-1.5 self-start rounded-full bg-brand-soft py-1 pl-1 pr-2">
      <AgentAvatar name={agent.name} seed={agent.id} size={20} />
      <Text numberOfLines={1} className="max-w-56 text-[13px] font-semibold text-brand-text">
        @{agent.name}
      </Text>
      {onRemove ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove ${agent.name}`}
          hitSlop={8}
          onPressIn={haptic.tap}
          onPress={onRemove}
          className="active:opacity-60"
        >
          <X size={13} color={colors.brand} strokeWidth={2.5} />
        </Pressable>
      ) : null}
    </View>
  )
}

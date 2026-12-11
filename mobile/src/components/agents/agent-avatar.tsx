import { View } from 'react-native'
import { cn } from 'heroui-native/utils'
import { Text } from '@/components/ui/text'
import { AGENT_STATUS_DOT, monogram } from '@/lib/agents'
import type { RunStatus } from '@/types/strategies'

/** An agent's face: the first letter of its name on the accent tint, with its status as a dot. */
export function AgentAvatar({ name, size = 40, status }: { name: string; size?: number; status?: RunStatus }) {
  const dot = Math.max(8, Math.round(size * 0.28))
  return (
    <View style={{ width: size, height: size }}>
      <View
        style={{ width: size, height: size, borderRadius: size / 2 }}
        className="items-center justify-center bg-brand-soft"
      >
        <Text style={{ fontSize: Math.round(size * 0.44) }} className="font-display font-bold text-brand-text">
          {monogram(name)}
        </Text>
      </View>
      {status ? (
        <View
          style={{ width: dot, height: dot, borderRadius: dot / 2 }}
          className={cn('absolute -bottom-px -right-px border-2 border-background', AGENT_STATUS_DOT[status])}
        />
      ) : null}
    </View>
  )
}

/** "Paper money": every agent trades paper money today, and says so wherever its value shows. */
export function PaperBadge() {
  return (
    <View className="self-start rounded-full bg-default px-2 py-0.5">
      <Text className="text-[11px] font-semibold text-muted">Paper money</Text>
    </View>
  )
}

import { Pressable, View } from 'react-native'
import Animated, { FadeInDown } from 'react-native-reanimated'
import { MessageCircle } from 'lucide-react-native'
import { ChangeText } from '@/components/ui/change-text'
import { Money } from '@/components/ui/money'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { AGENT_STATUS_LABEL, agentLine, needsYouLabel } from '@/lib/agents'
import { changePct } from '@/lib/strategies'
import { haptic } from '@/services/haptics'
import type { StrategyRunSummary } from '@/types/strategies'
import { AgentAvatar, PaperBadge } from './agent-avatar'

/** One agent on the home screen: who it is, what it is worth on paper, and what it last did. */
export function AgentCard({
  run,
  index,
  onOpen,
  onAsk,
}: {
  run: StrategyRunSummary
  index: number
  onOpen: () => void
  onAsk: () => void
}) {
  const colors = useColors()
  const change = changePct(run.valueUsd, run.startingUsd)
  return (
    <Animated.View entering={FadeInDown.delay(40 * Math.min(index, 6)).duration(260)}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${run.name}, ${AGENT_STATUS_LABEL[run.status]}`}
        onPressIn={haptic.tap}
        onPress={onOpen}
        className="gap-3 rounded-[24px] border border-border bg-panel p-4 active:opacity-80"
      >
        <View className="flex-row items-start gap-3">
          <AgentAvatar name={run.name} status={run.status} />
          <View className="flex-1 gap-1">
            <Text numberOfLines={1} className="text-[17px] font-semibold text-foreground">
              {run.name}
            </Text>
            <View className="flex-row items-center gap-2">
              <PaperBadge />
              <Text className="text-[13px] text-muted">{AGENT_STATUS_LABEL[run.status]}</Text>
            </View>
          </View>
          <View className="items-end gap-0.5">
            <Money value={run.valueUsd ?? undefined} className="text-[17px] font-semibold" />
            {change !== null ? (
              <ChangeText value={change} className="text-[13px]" />
            ) : (
              <Text className="text-[13px] text-muted">—</Text>
            )}
          </View>
        </View>

        <Text numberOfLines={2} className="text-[14px] leading-[20px] text-muted">
          {agentLine(run)}
        </Text>

        <View className="flex-row items-center justify-between gap-2">
          {run.openFindings > 0 ? (
            <View className="rounded-full bg-warning-soft px-2.5 py-1">
              <Text className="text-[12px] font-semibold text-warning">{needsYouLabel(run.openFindings)}</Text>
            </View>
          ) : (
            <View />
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Ask ${run.name}`}
            onPressIn={haptic.tap}
            onPress={onAsk}
            hitSlop={6}
            className="h-9 flex-row items-center gap-1.5 rounded-full bg-default px-3.5 active:opacity-70"
          >
            <MessageCircle size={15} color={colors.foreground} />
            <Text className="text-[14px] font-semibold text-foreground">Ask</Text>
          </Pressable>
        </View>
      </Pressable>
    </Animated.View>
  )
}
